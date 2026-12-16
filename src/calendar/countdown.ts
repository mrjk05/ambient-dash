// The countdown pass: events whose title has an hourglass (⏳ or ⌛), looked up to a year ahead.
// A cheap text scan keeps only those events (plus other blocks with the same UID, for changed days),
// so the long window never costs a full parse of the whole feed.
import { addDays, dateKey, keyToMs } from '../../public/js/tz.js';
import { hasMarker } from './clean.js';
import { parseFeed } from './parse.js';
import type { Tagged } from './merge.js';
import type { Kind } from './types.js';

export const COUNTDOWN_DAYS = 366;
export const COUNTDOWN_MAX = 20;
const RE_FOLD = /\r?\n[ \t]/g;
const RE_ALARM = /\nBEGIN:VALARM[\s\S]*?\nEND:VALARM[^\n]*/g;
const RE_SUMMARY = /\nSUMMARY[^:\r\n]*:([^\r\n]*)/;
const RE_UID = /\nUID[^:\r\n]*:([^\r\n]*)/;

/** The feed cut down to marked events, or null when no event is marked. */
export function markedFeed(raw: string): string | null {
  if (!/[⏳⌛]/u.test(raw)) return null;
  const blocks: { before: string; text: string; marked: boolean; uid: string }[] = [];
  let pos = 0;
  for (;;) {
    const i = raw.indexOf('\nBEGIN:VEVENT', pos);
    if (i < 0) break;
    const j = raw.indexOf('\nEND:VEVENT', i);
    if (j < 0) break;
    let e = raw.indexOf('\n', j + 1);
    if (e < 0) e = raw.length;
    const text = raw.slice(i, e);
    // An alarm inside the event can have its own SUMMARY.
    const flat = text.replace(RE_FOLD, '').replace(RE_ALARM, '');
    const sm = RE_SUMMARY.exec(flat);
    blocks.push({ before: raw.slice(pos, i), text, marked: !!sm && hasMarker(sm[1] as string), uid: (RE_UID.exec(flat)?.[1] ?? '').trim() });
    pos = e;
  }
  const uids = new Set(blocks.filter((b) => b.marked && b.uid).map((b) => b.uid));
  if (!blocks.some((b) => b.marked)) return null;
  // Everything between the events stays: time zones can come after them.
  return blocks.map((b) => b.before + (b.marked || uids.has(b.uid) ? b.text : '')).join('') + raw.slice(pos);
}

/** Marked events from today to 366 days ahead: the first coming one per UID, at most 20, soonest first. */
export function findCountdown(raw: string, o: { me: string[]; kind: Kind; cal: number }, now: number): Tagged[] {
  const reduced = markedFeed(raw);
  if (!reduced) return [];
  const today = dateKey(now);
  const r = parseFeed(reduced, { me: o.me, kind: o.kind, cal: o.cal, markedOnly: true, winStart: keyToMs(today), winEnd: keyToMs(addDays(today, COUNTDOWN_DAYS + 1)) });
  const seen = new Set<string>();
  const out: Tagged[] = [];
  const sorted = r.events.filter((e) => !e.bill && (e.allDay || e.end > now || e.start > now)).sort((a, b) => a.start - b.start);
  for (const e of sorted) {
    const k = e.uid || e.title;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
    if (out.length >= COUNTDOWN_MAX) break;
  }
  return out;
}
