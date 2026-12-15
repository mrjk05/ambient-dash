// The calendar store. Runs inside one Durable Object (SQLite-backed), so a big refresh gets that
// object's own CPU allowance and never blocks a page request.
//
//   read()    answers at once from storage. If the data is old, it asks for an alarm and returns.
//   refresh() runs in the alarm. Each calendar is fetched, parsed and saved on its own.
//
// Calendars are stored under the SHA-256 of kind+URL. The URL is never stored.
import { dateKey, TZ } from '../../public/js/tz.js';
import { CAL_TTL_MS, calendarHash, ConfigError, parseConfig, windowFor } from './index.js';
import { errorCode, fetchFeed, type FeedCode } from './feed.js';
import { mergeEvents, type Tagged } from './merge.js';
import { parseFeed } from './parse.js';
import type { CalendarConfig, Kind, NormEvent } from './types.js';

/** The part of DurableObjectStorage we use (so tests can fake it). */
export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(keys: string[]): Promise<unknown>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  getAlarm(): Promise<number | null>;
  setAlarm(time: number): Promise<void>;
}

interface Meta {
  /** Home window key + day of the last attempt */
  day: string;
  lastAttempt: number;
  hashes: string[];
}

interface CalRecord {
  kind: Kind;
  /** Home zone the events were worked out in. All-day times are wrong in any other zone. */
  zone: string;
  /** did the last attempt work? */
  ok: boolean;
  /** time of the last good copy (0 = never) */
  updatedAt: number;
  /** fixed failure category of the last attempt, when it failed */
  code?: FeedCode | 'unexpected';
  skipped: number;
  events: (NormEvent & { uid: string })[];
}

export type CalStatus = 'ok' | 'stale' | 'error' | 'loading';

export interface CalendarSection {
  status: 'ok' | 'stale' | 'error' | 'loading' | 'not_connected';
  updatedAt: number | null;
  events?: NormEvent[];
  calendars?: { kind: Kind; name: string; status: CalStatus; updatedAt: number | null }[];
}

/** A calendar with no record this long after a refresh started is broken, not loading. */
const LOADING_MAX_MS = 2 * 60000;
const cap = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);

const dayId = (now: number): string => windowFor(now).startKey + '|' + dateKey(now) + '|' + TZ;

/** Drop records worked out for another home zone. */
function forThisZone(recs: Map<string, CalRecord>): Map<string, CalRecord> {
  return new Map([...recs].filter(([, r]) => r.zone === TZ));
}

export class CalendarCore {
  constructor(
    private readonly st: Storage,
    private readonly secret: string | undefined,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async config(): Promise<{ cfg: CalendarConfig; hashes: string[] } | 'none' | 'bad'> {
    if (!this.secret || !this.secret.trim()) return 'none';
    const dev = (await this.st.get<boolean>('dev')) === true;
    try {
      const cfg = parseConfig(this.secret, dev);
      if (cfg.calendars.length === 0) return 'none';
      return { cfg, hashes: await Promise.all(cfg.calendars.map((c) => calendarHash(c.kind, c.url))) };
    } catch (e) {
      if (!(e instanceof ConfigError)) throw e;
      console.error('calendar config problem');
      return 'bad';
    }
  }

  /** Quick answer from storage. `dev` is the Worker's decision (host is localhost), not ours. */
  async read(now: number, dev: boolean): Promise<CalendarSection> {
    if ((await this.st.get<boolean>('dev')) !== dev) await this.st.put('dev', dev);
    const c = await this.config();
    if (c === 'none') {
      // Calendars were removed: do not keep their events.
      const left = [...(await this.st.list<CalRecord>({ prefix: 'cal:' })).keys()];
      if (left.length) await this.st.delete([...left, 'meta']);
      return { status: 'not_connected', updatedAt: null };
    }
    if (c === 'bad') return { status: 'error', updatedAt: null };
    const { cfg, hashes } = c;
    const recs = forThisZone(await this.st.list<CalRecord>({ prefix: 'cal:' }));
    const meta = await this.st.get<Meta>('meta');
    const old =
      !meta ||
      meta.day !== dayId(now) ||
      now - meta.lastAttempt >= CAL_TTL_MS ||
      meta.hashes.length !== hashes.length ||
      hashes.some((h) => !meta.hashes.includes(h));
    if (old && (await this.st.getAlarm()) === null) await this.st.setAlarm(now);

    const all: Tagged[] = [];
    const cals: NonNullable<CalendarSection['calendars']> = [];
    cfg.calendars.forEach((cal, i) => {
      const rec = recs.get('cal:' + hashes[i]);
      if (!rec) {
        const stuck = !!meta && meta.day.endsWith('|' + TZ) && meta.hashes.includes(hashes[i] as string) && now - meta.lastAttempt > LOADING_MAX_MS;
        cals.push({ kind: cal.kind, name: cal.name, status: stuck ? 'error' : 'loading', updatedAt: null });
        return;
      }
      for (const e of rec.events) all.push({ ...e, cal: i });
      cals.push({
        kind: cal.kind,
        name: cal.name,
        status: rec.ok ? 'ok' : rec.updatedAt > 0 ? 'stale' : 'error',
        updatedAt: rec.updatedAt > 0 ? rec.updatedAt : null,
      });
    });
    const stamps = cals.map((x) => x.updatedAt).filter((t): t is number => t !== null);
    if (cals.every((x) => x.status === 'loading')) return { status: 'loading', updatedAt: null, calendars: cals };
    const hasData = stamps.length > 0;
    const allOk = cals.every((x) => x.status === 'ok');
    return {
      status: allOk ? 'ok' : hasData ? 'stale' : 'error',
      updatedAt: hasData ? Math.min(...stamps) : null,
      events: mergeEvents(all),
      calendars: cals,
    };
  }

  /** The alarm body. Never throws: a failure keeps the last good copy and waits to be asked again. */
  async refresh(now: number): Promise<void> {
    try {
      const c = await this.config();
      if (c === 'none' || c === 'bad') return;
      const { cfg, hashes } = c;
      const dev = (await this.st.get<boolean>('dev')) === true;
      // Set first: even if we crash below, nobody retries before the next window.
      await this.st.put('meta', { day: dayId(now), lastAttempt: now, hashes } satisfies Meta);
      const existing = await this.st.list<CalRecord>({ prefix: 'cal:' });
      const gone = [...existing.keys()].filter((k) => !hashes.includes(k.slice(4)));
      if (gone.length) await this.st.delete(gone);
      const usable = forThisZone(existing);
      const win = windowFor(now);
      await Promise.all(
        cfg.calendars.map(async (cal, i) => {
          const key = 'cal:' + hashes[i];
          const prev = usable.get(key);
          let rec: CalRecord;
          try {
            const body = await fetchFeed(cal.url, this.fetchFn, dev);
            const r = parseFeed(body, { me: cfg.me, kind: cal.kind, cal: i, winStart: win.winStart, winEnd: win.winEnd });
            rec = { kind: cal.kind, zone: TZ, ok: true, updatedAt: now, skipped: r.skipped, events: r.events.map(({ cal: _c, ...e }) => ({ ...e, title: cap(e.title, 200), ...(e.detail ? { detail: cap(e.detail, 200) } : {}), ...(e.location ? { location: cap(e.location, 200) } : {}) })) };
            await this.st.put(key, rec);
          } catch (e) {
            const code = errorCode(e);
            console.error('calendar refresh failed:', i + 1, code);
            rec = { kind: cal.kind, zone: TZ, ok: false, code, updatedAt: prev?.updatedAt ?? 0, skipped: prev?.skipped ?? 0, events: prev?.events ?? [] };
            await this.st.put(key, rec);
          }
        }),
      );
    } catch {
      console.error('calendar refresh crashed');
    }
  }
}
