// What to show on Today and Week. Pure functions over normalised events.
// Event: { title, detail?, location?, start:ms, end:ms, allDay:boolean, kind:'kad'|'fam'|'per', big:boolean, birthday?:boolean }
// All-day events: start = home midnight of the first day, end = home midnight after the last day.
import { addDays, dateKey, DAY_NAMES, DAY_SHORT, fmt12, fmtHM, keyToMs, MONTH_SHORT, parts, weekdayIndex, weekStartKey } from './tz.js';

const KIND_RANK = { fam: 0, per: 1, kad: 2 };
const FALLBACK_MS = 15 * 60000;

/** End used for "is it still on". Zero-length timed events count as 15 minutes. */
export function endOf(e) {
  if (e.allDay) return e.end;
  return e.end > e.start ? e.end : e.start + FALLBACK_MS;
}

/** Does the event touch this home day? */
export function onDay(e, key) {
  const s = keyToMs(key);
  const n = keyToMs(addDays(key, 1));
  return e.start < n && endOf(e) > s;
}

/** Bills (all-day events with an amount) have their own line. They are not events. */
const notBills = (events) => events.filter((e) => !e.bill);

function byStart(a, b) {
  return a.start - b.start || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.title.localeCompare(b.title);
}

/**
 * Today page.
 * hero.mode: 'now' (on now), 'next' (next one today), 'none' (nothing else on today).
 * rows: up to 2 more. Overlapping-now first, then upcoming timed, then all-day.
 * tomorrow: up to 3 (all-day first, then by time).
 */
export function todayView(allEvents, nowMs) {
  const events = notBills(allEvents);
  const today = dateKey(nowMs);
  const tomorrow = addDays(today, 1);
  const timed = events.filter((e) => !e.allDay && onDay(e, today) && endOf(e) > nowMs).sort(byStart);
  const allDay = events.filter((e) => e.allDay && onDay(e, today)).sort(byStart);
  const live = timed.filter((e) => e.start <= nowMs);
  const upcoming = timed.filter((e) => e.start > nowMs);

  /** @type {any} */
  let hero;
  let rest;
  if (live.length) {
    const latest = live.reduce((a, b) => (b.start >= a.start ? b : a));
    hero = { mode: 'now', event: latest };
    rest = [...live.filter((e) => e !== latest), ...upcoming];
  } else if (upcoming.length) {
    hero = { mode: 'next', event: upcoming[0] };
    rest = upcoming.slice(1);
  } else {
    hero = { mode: 'none', event: null };
    rest = [];
  }
  const rows = [...rest, ...allDay].slice(0, 2);
  const tom = events
    .filter((e) => onDay(e, tomorrow))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || byStart(a, b))
    .slice(0, 3);
  return { hero, rows, tomorrow: tom, tomorrowTotal: events.filter((e) => onDay(e, tomorrow)).length };
}

function rankMain(e) {
  return e.birthday ? 0 : e.allDay ? 1 : 2;
}

function dayWord(key, todayKey) {
  if (key === todayKey) return 'Today';
  if (key === addDays(todayKey, 1)) return 'Tomorrow';
  return DAY_SHORT[weekdayIndex(key)];
}

/** "Wed 16" for the day an event is shown on (all-day events that started earlier show today). */
export function dayLabel(e, nowMs) {
  const todayKey = dateKey(nowMs);
  let key = dateKey(e.start);
  if (key < todayKey) key = todayKey;
  const p = parts(keyToMs(key) + 3600000);
  return { key, short: DAY_SHORT[weekdayIndex(key)] + ' ' + p.d, word: dayWord(key, todayKey) };
}

/** "Dec 14–20" or "Dec 28–Jan 3" */
export function rangeLabel(mondayKey) {
  const a = parts(keyToMs(mondayKey) + 3600000);
  const sunKey = addDays(mondayKey, 6);
  const b = parts(keyToMs(sunKey) + 3600000);
  if (a.m === b.m) return MONTH_SHORT[a.m - 1] + ' ' + a.d + '–' + b.d;
  return MONTH_SHORT[a.m - 1] + ' ' + a.d + '–' + MONTH_SHORT[b.m - 1] + ' ' + b.d;
}

/**
 * Week page.
 * days: Mon..Sun strip with markers (kinds of big events that day).
 * hero: tomorrow's main big event, else the next big one after that. tiles: next 3 big events, no repeats.
 * Nothing from today is used.
 */
export function weekView(allEvents, nowMs) {
  const events = notBills(allEvents);
  const today = dateKey(nowMs);
  const tomorrow = addDays(today, 1);
  const monday = weekStartKey(today);
  const big = events.filter((e) => e.big);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const key = addDays(monday, i);
    const kinds = [];
    for (const k of ['kad', 'fam', 'per']) {
      if (big.some((e) => e.kind === k && onDay(e, key))) kinds.push(k);
    }
    days.push({
      key,
      letter: 'MTWTFSS'[i],
      num: parseInt(key.slice(8), 10),
      past: key < today,
      today: key === today,
      kinds,
    });
  }
  // The hero and the tiles start from tomorrow. Today's events belong to the Today page.
  const fromTomorrow = keyToMs(tomorrow);
  const upcoming = big.filter((e) => endOf(e) > fromTomorrow).sort(byStart);
  const tom = upcoming
    .filter((e) => onDay(e, tomorrow))
    .sort((a, b) => rankMain(a) - rankMain(b) || byStart(a, b));
  const hero = tom[0] || upcoming[0] || null;
  const tiles = upcoming.filter((e) => e !== hero).slice(0, 3);
  return { range: rangeLabel(monday), days, hero, tiles };
}

/**
 * The Bills line on the Week page: bills from today to 7 days ahead (inclusive), soonest first.
 * Each: { key, day:'Fri'|'Today', name, amount }. A bill that started earlier but is still on counts as today.
 */
export function billsView(events, nowMs) {
  const today = dateKey(nowMs);
  const last = addDays(today, 7);
  const out = [];
  for (const e of events || []) {
    if (!e.allDay || !e.bill || e.end <= keyToMs(today)) continue;
    const key = dateKey(e.start) < today ? today : dateKey(e.start);
    if (key > last) continue;
    out.push({ key, day: key === today ? 'Today' : DAY_SHORT[weekdayIndex(key)], name: String(e.bill.name || 'Bill'), amount: String(e.bill.amount || '') });
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.name.localeCompare(b.name)));
}

/**
 * The Countdown page: events with an hourglass, soonest first, up to 366 days ahead.
 * Each: { title, kind, days, long:'Saturday 22 May', short:'Sat 22 May' }.
 * days = home calendar days from today to the start day. An event that is on now counts as today (0).
 */
export function countdownView(events, nowMs) {
  const today = dateKey(nowMs);
  const out = [];
  for (const e of events || []) {
    if (endOf(e) <= nowMs) continue;
    const key = dateKey(e.start) < today ? today : dateKey(e.start);
    const days = Math.round((keyToMs(key) - keyToMs(today)) / 86400000);
    if (days > 366) continue;
    const p = parts(keyToMs(key) + 3600000);
    const wd = weekdayIndex(key);
    const tail = p.d + ' ' + MONTH_SHORT[p.m - 1];
    out.push({ title: e.title, kind: e.kind, days, start: e.start, long: DAY_NAMES[wd] + ' ' + tail, short: DAY_SHORT[wd] + ' ' + tail });
  }
  return out.sort((a, b) => a.days - b.days || a.start - b.start || a.title.localeCompare(b.title));
}

/** "2 PM" / "All day" for week cards. */
export function timeLabel(e) {
  return e.allDay ? 'All day' : fmt12(e.start);
}

/** "until 1:30" (adds the day when it ends on another day). */
export function untilLabel(e, nowMs) {
  if (e.allDay || e.end <= e.start) return '';
  const end = e.end;
  const k = dateKey(end);
  if (k === dateKey(nowMs)) return 'until ' + fmtHM(end);
  return 'until ' + DAY_SHORT[weekdayIndex(k)] + ' ' + fmtHM(end);
}

/** Neutral fallbacks. Real names come from the calendars in /api/data after login. */
export const KIND_NAMES = { kad: 'Work', fam: 'Family', per: 'Personal' };

/**
 * Names for the legend and the hero, by kind. They come from each calendar's name in /api/data
 * (after login). Without a name, the neutral fallback is used.
 * @param {Array<{kind:string,name?:string}>|undefined} calendars
 */
export function kindNames(calendars) {
  const out = { ...KIND_NAMES };
  const seen = {};
  for (const c of calendars || []) {
    const name = c && typeof c.name === 'string' ? c.name.trim() : '';
    if (name) (seen[c.kind] ||= new Set()).add(name);
  }
  // Two calendars of one kind (his work, her work) share the plain word. One name would mislabel the other.
  for (const k in seen) if (seen[k].size === 1) out[k] = [...seen[k]][0];
  return out;
}

/** How many calendars could not be loaded (their last try failed). 0 when we do not know. */
export function calendarsDown(section) {
  if (!section || !Array.isArray(section.calendars)) return 0;
  return section.calendars.filter((c) => c.status === 'error' || c.status === 'stale').length;
}

/**
 * A short server hiccup must not wipe good events off the screen. When the new calendar section is an
 * error with no events, keep the old one, marked stale so the "unavailable" note shows.
 */
export function keepCalendar(old, next) {
  if (!next || next.status !== 'error' || next.events) return next;
  if (!old || !Array.isArray(old.events)) return next;
  return { ...old, status: 'stale', calendars: (old.calendars || []).map((c) => ({ ...c, status: 'stale' })) };
}

/** The small note for a page: "1 calendar unavailable". Empty when all is well. */
export function downNote(section) {
  const n = calendarsDown(section);
  return n === 0 ? '' : n + (n === 1 ? ' calendar unavailable' : ' calendars unavailable');
}
