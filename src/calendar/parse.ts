// ICS text -> normalised events inside a window. Uses ical.js for parsing and recurrence rules.
// Time zones: wall-clock fields from ical.js are converted with Intl (IANA and Outlook Windows
// names). A feed's own VTIMEZONE is used only for zone names we do not know.
import ICAL from 'ical.js';
import { addDays, dateKey, keyParts, keyToMs, localToMs } from '../../public/js/tz.js';
import { cleanTitle, hasMarker, detectBill, isBirthday, isRealLocation, shortLocation } from './clean.js';
import { prefilterIcs, type Prefiltered, type PrefilterStats } from './prefilter.js';
import { FeedError } from './feed.js';
import type { Tagged } from './merge.js';
import type { Kind } from './types.js';
import { DEFAULT_ZONE, msToWall, resolveZone, wallToMs } from './zone.js';

const ITER_CAP = 20000;
const DAY = 86400000;

export interface ParseOptions {
  me: string[];
  kind: Kind;
  /** Calendar index, copied onto every event (used when merging). */
  cal: number;
  winStart: number;
  winEnd: number;
  /** Countdown pass: only events whose own title has an hourglass. */
  markedOnly?: boolean;
}

type Spec = { k: 'utc' } | { k: 'iana'; zone: string } | { k: 'vtz'; tz: any };

// ical.js has loose types for properties and values, so the helpers below work on `any`.
function specOf(prop: any, t: any): Spec {
  if (t.zone && (t.zone === ICAL.Timezone.utcTimezone || t.zone.tzid === 'UTC')) return { k: 'utc' };
  const tzid: string | null = prop.getParameter('tzid') ?? null;
  const iana = resolveZone(tzid);
  if (iana) return iana === 'UTC' ? { k: 'utc' } : { k: 'iana', zone: iana };
  if (t.zone && t.zone !== ICAL.Timezone.localTimezone && t.zone.tzid && t.zone.tzid !== 'floating' && typeof t.zone.utcOffset === 'function') {
    return { k: 'vtz', tz: t.zone };
  }
  return { k: 'iana', zone: DEFAULT_ZONE };
}

function toMs(t: any, spec: Spec, asDate = false): number {
  if (t.isDate || asDate) return localToMs(t.year, t.month, t.day);
  switch (spec.k) {
    case 'utc':
      return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
    case 'iana':
      return wallToMs(spec.zone, t.year, t.month, t.day, t.hour, t.minute, t.second);
    case 'vtz': {
      const wall = ICAL.Time.fromData({ year: t.year, month: t.month, day: t.day, hour: t.hour, minute: t.minute, second: t.second });
      const off: number = spec.tz.utcOffset(wall);
      return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - off * 1000;
    }
  }
}

const text = (c: any, name: string): string => {
  const v = c.getFirstPropertyValue(name);
  return typeof v === 'string' ? v : v == null ? '' : String(v);
};

function address(v: unknown): string {
  return String(v ?? '').replace(/^mailto:/i, '').trim().toLowerCase();
}

function buildEvent(c: any, startMs: number, endMs: number, allDay: boolean, o: ParseOptions, me: Set<string>): Tagged | null {
  const status = text(c, 'status').toUpperCase();
  if (status === 'CANCELLED') return null;
  if (o.markedOnly && !hasMarker(text(c, 'summary'))) return null;
  let others = 0;
  for (const a of c.getAllProperties('attendee') as any[]) {
    const addr = address(a.getFirstValue());
    const cu = String(a.getParameter('cutype') ?? '').toUpperCase();
    if (me.has(addr)) {
      if (String(a.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED') return null;
    } else if (cu !== 'RESOURCE' && cu !== 'ROOM' && addr) {
      others++;
    }
  }
  if (others === 0) {
    const org = address(c.getFirstPropertyValue('organizer'));
    if (org && !me.has(org) && c.getAllProperties('attendee').length > 0) others++;
  }
  const rawLoc = text(c, 'location');
  const place = isRealLocation(rawLoc);
  const { title, detail } = cleanTitle(text(c, 'summary'));
  const birthday = isBirthday(title);
  const bill = allDay ? detectBill(title) : null;
  const big = place || others > 0 || birthday || (allDay && o.kind !== 'kad');
  return {
    title,
    detail,
    location: place ? shortLocation(rawLoc) : '',
    start: startMs,
    end: endMs,
    allDay,
    kind: o.kind,
    big,
    birthday,
    ...(bill ? { bill } : {}),
    uid: text(c, 'uid'),
    cal: o.cal,
  };
}

function overlaps(s: number, e: number, o: ParseOptions): boolean {
  return s < o.winEnd && Math.max(e, s + 1) > o.winStart;
}

/** Length of the event: whole days for all-day, else milliseconds. */
function duration(c: any, t0: any, spec: Spec, startMs: number, forced = false): number {
  const allDay = !!t0.isDate || forced;
  const endProp = c.getFirstProperty('dtend');
  let ms: number | null = null;
  if (endProp) {
    const te = endProp.getFirstValue();
    ms = toMs(te, specOf(endProp, te), forced) - startMs;
  } else {
    const dur = c.getFirstPropertyValue('duration');
    if (dur && typeof dur.toSeconds === 'function') ms = dur.toSeconds() * 1000;
  }
  if (allDay) return Math.max(1, Math.round((ms ?? DAY) / DAY));
  return Math.max(0, ms ?? 0);
}

function emitOne(c: any, startMs: number, dur: number, allDay: boolean, o: ParseOptions, me: Set<string>, out: Tagged[]): void {
  const endMs = allDay ? keyToMs(addDays(dateKey(startMs + 3600000), dur)) : startMs + dur;
  if (!overlaps(startMs, endMs, o)) return;
  const ev = buildEvent(c, startMs, endMs, allDay, o, me);
  if (ev) out.push(ev);
}

/** Whole periods we can skip at the start of a simple DAILY or WEEKLY rule. Reduces COUNT to match. */
function shiftDays(t0: any, rule: any, o: ParseOptions): number {
  if (rule.getComponent('BYSETPOS').length) return 0;
  const step = (rule.interval || 1) * (rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : 0);
  if (!step) return 0;
  const startDay = Date.UTC(t0.year, t0.month - 1, t0.day) / DAY;
  const tk = keyParts(addDays(dateKey(o.winStart), -10));
  const target = Date.UTC(tk.y, tk.m - 1, tk.d) / DAY;
  const k = Math.floor((target - startDay) / step);
  if (k <= 0) return 0;
  if (rule.count) {
    // With COUNT, every period must give exactly one occurrence, so we can count the skipped ones.
    const simple = ['BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYYEARDAY', 'BYWEEKNO', 'BYHOUR', 'BYMINUTE', 'BYSECOND'].every((n) => rule.getComponent(n).length === 0);
    if (!simple) return 0;
    rule.count = rule.count - k;
    if (rule.count <= 0) return -1; // the whole series ended before the window
  }
  return k * step;
}

function processMaster(c: any, o: ParseOptions, me: Set<string>, skip: Set<number>, out: Tagged[]): void {
  if (text(c, 'status').toUpperCase() === 'CANCELLED') return;
  const dp = c.getFirstProperty('dtstart');
  if (!dp) return;
  const t0 = dp.getFirstValue();
  // Outlook writes some all-day events as midnight-to-midnight times with a flag.
  const forced = !t0.isDate && text(c, 'x-microsoft-cdo-alldayevent').toUpperCase() === 'TRUE';
  const allDay = !!t0.isDate || forced;
  const spec = specOf(dp, t0);
  const startMs0 = toMs(t0, spec, forced);
  const dur = duration(c, t0, spec, startMs0, forced);
  const rules = c.getAllProperties('rrule') as any[];
  const rdates = c.getAllProperties('rdate') as any[];
  if (rules.length === 0 && rdates.length === 0) {
    emitOne(c, startMs0, dur, allDay, o, me, out);
    return;
  }
  const ex = new Set<number>(skip);
  for (const p of c.getAllProperties('exdate') as any[]) {
    for (const v of p.getValues() as any[]) ex.add(toMs(v, specOf(p, v), forced));
  }
  const seen = new Set<number>();
  const add = (ms: number): void => {
    if (seen.has(ms) || ex.has(ms)) return;
    seen.add(ms);
    emitOne(c, ms, dur, allDay, o, me, out);
  };
  add(startMs0);
  for (const p of rdates) {
    for (const v of p.getValues() as any[]) {
      const tv = v && v.start ? v.start : v;
      add(toMs(tv, specOf(p, tv), forced));
    }
  }
  for (const rp of rules) {
    const rule = rp.getFirstValue();
    if (!rule) continue;
    // Some feeds give a date-only UNTIL for a timed event: that whole day still counts.
    if (rule.until && rule.until.isDate && !t0.isDate) {
      rule.until = ICAL.Time.fromData({ year: rule.until.year, month: rule.until.month, day: rule.until.day, hour: 23, minute: 59, second: 59 });
    }
    // UNTIL is usually UTC; compare it in the event's own wall clock.
    if (rule.until && !rule.until.isDate && spec.k !== 'utc' && rule.until.zone && rule.until.zone.tzid === 'UTC') {
      const um = Date.UTC(rule.until.year, rule.until.month - 1, rule.until.day, rule.until.hour, rule.until.minute, rule.until.second);
      const w = msToWall(spec.k === 'iana' ? spec.zone : DEFAULT_ZONE, um);
      rule.until = ICAL.Time.fromData({ year: w.y, month: w.m, day: w.d, hour: w.h, minute: w.mi, second: w.s });
    }
    const start = t0.clone();
    const sh = shiftDays(t0, rule, o);
    if (sh < 0) continue;
    if (sh) start.adjust(sh, 0, 0, 0);
    const it = rule.iterator(start);
    for (let n = 0; n < ITER_CAP; n++) {
      const t = it.next();
      if (!t) break;
      const ms = toMs(t, spec, forced);
      if (ms >= o.winEnd) break;
      add(ms);
    }
  }
}

/** Drop VTIMEZONE blocks for zones we resolve ourselves (keeps ical.js work small). */
function stripKnownZones(t: string): string {
  return t.replace(/BEGIN:VTIMEZONE\r?\n[\s\S]*?END:VTIMEZONE\r?\n?/g, (blk) => {
    const m = /TZID:([^\r\n]+)/.exec(blk);
    return m && resolveZone(m[1]) ? '' : blk;
  });
}

export interface ParseResult {
  events: Tagged[];
  stats: PrefilterStats;
  /** VEVENT blocks that could not be read and were skipped. */
  skipped: number;
}

function readRoots(filtered: Prefiltered): { roots: any[]; skipped: number } {
  const reduced = stripKnownZones(filtered.text);
  try {
    const jcal: any = ICAL.parse(reduced);
    return { roots: Array.isArray(jcal) && typeof jcal[0] === 'string' ? [jcal] : jcal, skipped: 0 };
  } catch {
    // One bad event spoils a whole-feed parse. Read the events one by one instead.
  }
  const shell = stripKnownZones(filtered.shell).replace(/\r?\nEND:VCALENDAR\s*$/, '');
  const roots: any[] = [];
  let skipped = 0;
  for (const block of filtered.blocks) {
    try {
      roots.push(ICAL.parse(shell + block + '\r\nEND:VCALENDAR\r\n'));
    } catch {
      skipped++;
    }
  }
  // Nothing readable: say so, so the last good copy stays. Never report it as an empty calendar.
  if (roots.length === 0) throw new FeedError('parse');
  return { roots, skipped };
}

/**
 * Parse one feed. Returns events inside the window, plus how much the text scan cut away.
 * A bad event is skipped and counted. It never fails the feed.
 */
export function parseFeed(raw: string, o: ParseOptions): ParseResult {
  const startKey = dateKey(o.winStart);
  const endKey = dateKey(o.winEnd);
  const filtered = prefilterIcs(raw, startKey, endKey);
  const me = new Set(o.me.map((m) => m.toLowerCase()));
  const events: Tagged[] = [];
  const { roots, skipped: unreadable } = readRoots(filtered);
  let skipped = unreadable;
  const masters = new Map<string, any>();
  const overrides: any[] = [];
  const standalone: any[] = [];
  for (const j of roots) {
    const root = new ICAL.Component(j);
    for (const c of root.getAllSubcomponents('vevent') as any[]) {
      if (c.hasProperty('recurrence-id')) overrides.push(c);
      else if (c.hasProperty('rrule') || c.hasProperty('rdate')) {
        const uid = text(c, 'uid');
        if (uid && !masters.has(uid)) masters.set(uid, c);
        else standalone.push(c);
      } else standalone.push(c);
    }
  }
  // Instances replaced or cancelled by an override.
  const skipByUid = new Map<string, Set<number>>();
  const goodOverrides: any[] = [];
  for (const ov of overrides) {
    try {
      const rp = ov.getFirstProperty('recurrence-id');
      const rv = rp.getFirstValue();
      const uid = text(ov, 'uid');
      let s = skipByUid.get(uid);
      if (!s) skipByUid.set(uid, (s = new Set()));
      s.add(toMs(rv, specOf(rp, rv)));
      goodOverrides.push(ov);
    } catch {
      skipped++;
    }
  }
  const guarded = (fn: () => void): void => {
    try {
      fn();
    } catch {
      skipped++;
    }
  };
  for (const [uid, c] of masters) guarded(() => processMaster(c, o, me, skipByUid.get(uid) ?? new Set(), events));
  for (const c of standalone) guarded(() => processMaster(c, o, me, new Set(), events));
  for (const ov of goodOverrides) {
    guarded(() => {
      const dp = ov.getFirstProperty('dtstart');
      if (!dp) return;
      const t0 = dp.getFirstValue();
      const spec = specOf(dp, t0);
      const startMs = toMs(t0, spec);
      emitOne(ov, startMs, duration(ov, t0, spec, startMs), !!t0.isDate, o, me, events);
    });
  }
  return { events, stats: filtered.stats, skipped };
}
