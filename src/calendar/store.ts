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
import { findCountdown } from './countdown.js';
import { mergeEvents, type Tagged } from './merge.js';
import { parseFeed } from './parse.js';
import { countWords, shortByRule, shortenWithAi, titleKey, type AiLike } from './titles.js';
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
  /** Hourglass events up to a year ahead. Old records do not have this. */
  countdown?: (NormEvent & { uid: string })[];
}

/** Used for the countdown page: only these fields leave the server. */
export interface CountdownItem {
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  kind: Kind;
}

export type CalStatus = 'ok' | 'stale' | 'error' | 'loading';

export interface CalendarSection {
  status: 'ok' | 'stale' | 'error' | 'loading' | 'not_connected';
  updatedAt: number | null;
  events?: NormEvent[];
  countdown?: CountdownItem[];
  calendars?: { kind: Kind; name: string; status: CalStatus; updatedAt: number | null }[];
}

/** A calendar with no record this long after a refresh started is broken, not loading. */
const LOADING_MAX_MS = 2 * 60000;
const cap = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);

/** At most this many NEW titles go to the AI in one refresh. */
export const MAX_NEW_TITLES = 20;
/** New titles sent to the AI in one UTC day (the free allowance also resets at 00:00 UTC). */
const MAX_TITLES_A_DAY = 200;
/** The whole title step must end in about this long. */
export const TITLE_STEP_MS = 25000;
const GROUP = 4;
const DELETE_MAX = 128;

export interface TitleOptions {
  /** Workers AI. Without it the plain rule shortens titles. */
  ai?: AiLike;
  /** SHORT_TITLES = "off": titles stay as they are. */
  off?: boolean;
  /** Time limit for the title step (tests make it small). */
  stepMs?: number;
}

/** DO storage deletes at most 128 keys a call. */
async function deleteAll(st: Storage, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += DELETE_MAX) await st.delete(keys.slice(i, i + DELETE_MAX));
}

const isLong = (e: { title: string; bill?: unknown }): boolean => !e.bill && countWords(e.title) > 4;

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
    private readonly titles: TitleOptions = {},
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
      const shorts = [...(await this.st.list<unknown>({ prefix: 't:' })).keys()];
      if (left.length) await deleteAll(this.st, [...left, 'meta']);
      if (shorts.length) await deleteAll(this.st, shorts);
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
    const cdAll: Tagged[] = [];
    const cals: NonNullable<CalendarSection['calendars']> = [];
    cfg.calendars.forEach((cal, i) => {
      const rec = recs.get('cal:' + hashes[i]);
      if (!rec) {
        const stuck = !!meta && meta.day.endsWith('|' + TZ) && meta.hashes.includes(hashes[i] as string) && now - meta.lastAttempt > LOADING_MAX_MS;
        cals.push({ kind: cal.kind, name: cal.name, status: stuck ? 'error' : 'loading', updatedAt: null });
        return;
      }
      for (const e of rec.events) all.push({ ...e, cal: i });
      for (const e of rec.countdown ?? []) cdAll.push({ ...e, cal: i });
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
    // Merge on the FULL titles first. Only then swap in the short ones.
    const events = mergeEvents(all);
    const countdown = mergeEvents(cdAll);
    const short = await this.shortMap([...events, ...countdown]);
    const swap = <T extends { title: string }>(e: T): T => (short.has(e.title) ? { ...e, title: short.get(e.title) as string } : e);
    return {
      status: allOk ? 'ok' : hasData ? 'stale' : 'error',
      updatedAt: hasData ? Math.min(...stamps) : null,
      events: events.map(swap),
      countdown: countdown.map(swap).map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay, kind: e.kind })),
      calendars: cals,
    };
  }

  /** Full title -> short title, for the long titles in these events. Empty when shortening is off. */
  private async shortMap(events: { title: string; bill?: unknown }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (this.titles.off) return out;
    const longs = [...new Set(events.filter(isLong).map((e) => e.title))];
    if (longs.length === 0) return out;
    const cached = await this.st.list<{ s?: unknown }>({ prefix: 't:' });
    for (const t of longs) {
      const hit = cached.get(await titleKey(t));
      out.set(t, hit && typeof hit.s === 'string' && hit.s ? hit.s : shortByRule(t));
    }
    return out;
  }

  /** After the calendars are saved: drop old short titles, then ask the AI for new ones. Never throws. */
  private async titleStep(hashes: string[], now: number): Promise<void> {
    if (this.titles.off) return;
    let stopped = false;
    const work = async (): Promise<void> => {
      const recs = forThisZone(await this.st.list<CalRecord>({ prefix: 'cal:' }));
      const stored: (NormEvent & { uid: string })[] = [];
      for (const h of hashes) {
        const r = recs.get('cal:' + h);
        if (r) stored.push(...r.events, ...(r.countdown ?? []));
      }
      const longs = [...new Set(stored.filter(isLong).map((e) => e.title))];
      const keyOf = new Map<string, string>();
      for (const t of longs) keyOf.set(t, await titleKey(t));
      const live = new Set(keyOf.values());
      const cached = await this.st.list<unknown>({ prefix: 't:' });
      const dead = [...cached.keys()].filter((k) => !live.has(k));
      if (dead.length) await deleteAll(this.st, dead);
      const ai = this.titles.ai;
      if (!ai) return;
      // Titles that can still be shown (plus countdown), soonest first.
      const order = stored.filter((e) => isLong(e) && (e.end > now || e.start > now)).sort((a, b) => a.start - b.start);
      const todo: string[] = [];
      for (const e of order) {
        const k = keyOf.get(e.title) as string;
        if (!cached.has(k) && !todo.includes(e.title)) todo.push(e.title);
        if (todo.length >= MAX_NEW_TITLES) break;
      }
      if (todo.length === 0) return;
      // A flood of new invites must not burn the free daily allowance.
      const day = new Date(now).toISOString().slice(0, 10);
      const used = await this.st.get<{ day: string; n: number }>('aiday');
      const spent = used?.day === day ? used.n : 0;
      todo.splice(Math.max(0, MAX_TITLES_A_DAY - spent));
      if (todo.length === 0) return;
      await this.st.put('aiday', { day, n: spent + todo.length });
      let failed = false;
      for (let i = 0; i < todo.length && !failed && !stopped; i += GROUP) {
        await Promise.all(
          todo.slice(i, i + GROUP).map(async (t) => {
            try {
              const answer = await shortenWithAi(ai, t);
              // Saved even when it comes back after the time limit: it is paid for.
              await this.st.put(keyOf.get(t) as string, { s: answer });
            } catch {
              // Network, limit or binding trouble: not saved, and no more calls this time.
              failed = true;
            }
          }),
        );
      }
      if (failed) console.error('short titles: AI unavailable');
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        work(),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            stopped = true;
            console.error('short titles: time limit');
            resolve();
          }, this.titles.stepMs ?? TITLE_STEP_MS);
        }),
      ]);
    } catch {
      console.error('short titles failed');
    } finally {
      stopped = true;
      clearTimeout(timer);
    }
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
            let countdown = prev?.countdown;
            try {
              countdown = findCountdown(body, { me: cfg.me, kind: cal.kind, cal: i }, now).map(({ cal: _c, ...e }) => ({ ...e, title: cap(e.title, 200) }));
            } catch {
              console.error('countdown pass failed:', i + 1);
            }
            rec = { kind: cal.kind, zone: TZ, ok: true, updatedAt: now, skipped: r.skipped, ...(countdown ? { countdown } : {}), events: r.events.map(({ cal: _c, ...e }) => ({ ...e, title: cap(e.title, 200), ...(e.detail ? { detail: cap(e.detail, 200) } : {}), ...(e.location ? { location: cap(e.location, 200) } : {}) })) };
            await this.st.put(key, rec);
          } catch (e) {
            const code = errorCode(e);
            console.error('calendar refresh failed:', i + 1, code);
            rec = { kind: cal.kind, zone: TZ, ok: false, code, updatedAt: prev?.updatedAt ?? 0, skipped: prev?.skipped ?? 0, events: prev?.events ?? [], ...(prev?.countdown ? { countdown: prev.countdown } : {}) };
            await this.st.put(key, rec);
          }
        }),
      );
      await this.titleStep(hashes, now);
    } catch {
      console.error('calendar refresh crashed');
    }
  }
}
