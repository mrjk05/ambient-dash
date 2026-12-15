// Home time helpers. All "day" maths in the app goes through here, never the host's zone.
// Plain ES module: used by the Worker, the browser and the tests.

/** Used until a zone is set (and in the tests). */
export const DEFAULT_TZ = 'Australia/Sydney';

const makeFormat = (zone) => new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** The home time zone. Everyone who imports this sees the change made by setTimeZone. */
export let TZ = DEFAULT_TZ;
let fmt = makeFormat(TZ);
let asked = TZ;

/**
 * Set the home time zone (an IANA name like "Europe/London").
 * @param {unknown} zone
 * @returns {boolean} false when the name is not a real zone (nothing changes then)
 */
export function setTimeZone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  if (zone === asked) return true;
  if (/^[+-]/.test(zone)) return false; // "+10:00" has no clock changes, and the weather service refuses it
  let next;
  try { next = makeFormat(zone); } catch (e) { return false; }
  // "europe/london" works here but not at the weather service, so keep the proper spelling.
  const proper = next.resolvedOptions().timeZone;
  TZ = proper.toLowerCase() === zone.toLowerCase() ? proper : zone;
  asked = zone;
  fmt = next;
  offsets = cacheOffsets(exactOffset);
  return true;
}

/**
 * Wall-clock parts of an instant at home.
 * @param {number} ms
 */
export function parts(ms) {
  const o = { y: 0, m: 0, d: 0, h: 0, mi: 0, s: 0 };
  for (const p of fmt.formatToParts(new Date(ms))) {
    switch (p.type) {
      case 'year': o.y = +p.value; break;
      case 'month': o.m = +p.value; break;
      case 'day': o.d = +p.value; break;
      case 'hour': o.h = +p.value; break;
      case 'minute': o.mi = +p.value; break;
      case 'second': o.s = +p.value; break;
    }
  }
  return o;
}

const DAY_MS = 86400000;

/**
 * Wrap a slow exact offset function with a per-day cache. If the offset is the same at the start
 * and the end of a UTC day, it is the same all day (zones change at most once a day), so the slow
 * function runs only about twice per day, and on days with a switch.
 * @param {(ms:number)=>number} exact
 */
export function cacheOffsets(exact) {
  /** @type {Map<number, number>} */
  const atDayStart = new Map();
  const start = (d) => {
    let v = atDayStart.get(d);
    if (v === undefined) {
      v = exact(d * DAY_MS);
      atDayStart.set(d, v);
    }
    return v;
  };
  return (ms) => {
    const d = Math.floor(ms / DAY_MS);
    const a = start(d);
    return a === start(d + 1) ? a : exact(ms);
  };
}

function exactOffset(ms) {
  const p = parts(ms);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Offset of home from UTC at an instant, in ms (positive = ahead). */
export function offsetAt(ms) {
  return offsets(ms);
}
let offsets = cacheOffsets(exactOffset);

/**
 * Instant for a home wall-clock time. Times that do not exist (spring forward) move forward.
 * @param {number} y @param {number} m 1-12 @param {number} d @param {number} [h] @param {number} [mi] @param {number} [s]
 */
export function localToMs(y, m, d, h = 0, mi = 0, s = 0) {
  return wallToInstant(Date.UTC(y, m - 1, d, h, mi, s), offsetAt);
}

/**
 * Wall-clock fields (written as if they were UTC) to the real instant.
 * A wall time that happens twice (clocks go back) gives the FIRST one (RFC 5545).
 * A wall time that never happens (clocks go forward) is read with the offset from before the switch.
 * @param {number} guess @param {(ms:number)=>number} offsetFn
 */
export function wallToInstant(guess, offsetFn) {
  const o1 = offsetFn(guess - DAY_MS);
  const o2 = offsetFn(guess + DAY_MS);
  let best = null;
  for (const o of o1 === o2 ? [o1] : [o1, o2]) {
    const c = guess - o;
    if (offsetFn(c) === o && (best === null || c < best)) best = c;
  }
  return best === null ? guess - o1 : best;
}

const pad = (n) => (n < 10 ? '0' + n : '' + n);

/** 'YYYY-MM-DD' for an instant, home day. */
export function dateKey(ms) {
  const p = parts(ms);
  return p.y + '-' + pad(p.m) + '-' + pad(p.d);
}

/** @param {string} key */
export function keyParts(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** Instant of home midnight at the start of a date key. */
export function keyToMs(key) {
  const { y, m, d } = keyParts(key);
  return localToMs(y, m, d);
}

/** Date key n days from another (calendar arithmetic, no zone involved). */
export function addDays(key, n) {
  const { y, m, d } = keyParts(key);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

/** 0 = Monday ... 6 = Sunday */
export function weekdayIndex(key) {
  const { y, m, d } = keyParts(key);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Monday of the week that holds this date key. */
export function weekStartKey(key) {
  return addDays(key, -weekdayIndex(key));
}

/** Minutes since home midnight (wall clock). */
export function minutesOfDay(ms) {
  const p = parts(ms);
  return p.h * 60 + p.mi;
}

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2 PM", "10:30 AM" */
export function fmt12(ms) {
  const p = parts(ms);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return h12 + (p.mi ? ':' + pad(p.mi) : '') + ' ' + (p.h < 12 ? 'AM' : 'PM');
}

/** "2:00", "11:15" (12-hour, no suffix) */
export function fmtHM(ms) {
  const p = parts(ms);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return h12 + ':' + pad(p.mi);
}
