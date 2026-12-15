// Time zone resolution for calendar feeds. Wall-clock fields in a named zone -> instant.
// Uses Intl (the same ICU that the home-zone maths uses), so DST is always right.
import { cacheOffsets, wallToInstant } from '../../public/js/tz.js';

/** Windows zone names (Outlook) -> IANA. */
const WINDOWS: Record<string, string> = {
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'E. Australia Standard Time': 'Australia/Brisbane',
  'AUS Central Standard Time': 'Australia/Darwin',
  'Cen. Australia Standard Time': 'Australia/Adelaide',
  'W. Australia Standard Time': 'Australia/Perth',
  'Tasmania Standard Time': 'Australia/Hobart',
  'New Zealand Standard Time': 'Pacific/Auckland',
  'UTC': 'UTC',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'India Standard Time': 'Asia/Kolkata',
  'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'Singapore Standard Time': 'Asia/Singapore',
  'Arabian Standard Time': 'Asia/Dubai',
  'South Africa Standard Time': 'Africa/Johannesburg',
};

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();

function formatter(zone: string): Intl.DateTimeFormat | null {
  let f = fmtCache.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric',
      });
    } catch {
      f = null;
    }
    fmtCache.set(zone, f);
  }
  return f;
}

/** IANA name for a TZID, or null when we cannot tell (custom names). */
export function resolveZone(tzid: string | null | undefined): string | null {
  if (!tzid) return null;
  const id = tzid.trim().replace(/^"|"$/g, '');
  const win = WINDOWS[id];
  if (win) return win;
  if (/Canberra|Melbourne|Sydney/i.test(id) && /UTC\s*\+\s*1[01]/i.test(id)) return 'Australia/Sydney';
  if (formatter(id)) return id;
  // Some feeds prefix the zone, e.g. "/mozilla.org/20050126_1/Australia/Sydney".
  const tail = /([A-Za-z_]+\/[A-Za-z_]+)$/.exec(id);
  if (tail && formatter(tail[1] as string)) return tail[1] as string;
  return null;
}

const offsetFns = new Map<string, (ms: number) => number>();

function offsetAt(zone: string, ms: number): number {
  let fn = offsetFns.get(zone);
  if (!fn) {
    fn = cacheOffsets((t) => exactOffsetAt(zone, t));
    offsetFns.set(zone, fn);
  }
  return fn(ms);
}

function exactOffsetAt(zone: string, ms: number): number {
  const f = formatter(zone) as Intl.DateTimeFormat;
  let y = 0, m = 0, d = 0, h = 0, mi = 0, s = 0;
  for (const p of f.formatToParts(new Date(ms))) {
    switch (p.type) {
      case 'year': y = +p.value; break;
      case 'month': m = +p.value; break;
      case 'day': d = +p.value; break;
      case 'hour': h = +p.value; break;
      case 'minute': mi = +p.value; break;
      case 'second': s = +p.value; break;
    }
  }
  return Date.UTC(y, m - 1, d, h, mi, s) - Math.floor(ms / 1000) * 1000;
}

/** Wall-clock fields in an IANA zone to an instant. */
export function wallToMs(zone: string, y: number, m: number, d: number, h: number, mi: number, s = 0): number {
  if (zone === 'UTC') return Date.UTC(y, m - 1, d, h, mi, s);
  return wallToInstant(Date.UTC(y, m - 1, d, h, mi, s), (t) => offsetAt(zone, t));
}

/** Wall-clock fields of an instant in an IANA zone. */
export function msToWall(zone: string, ms: number): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const off = zone === 'UTC' ? 0 : offsetAt(zone, ms);
  const t = new Date(ms + off);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() };
}

/** The home zone, for times that carry no zone. A live link: it follows setTimeZone. */
export { TZ as DEFAULT_ZONE } from '../../public/js/tz.js';
