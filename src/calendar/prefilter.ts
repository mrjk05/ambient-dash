// Cheap text scan that drops VEVENT blocks we will never show, before ical.js parses anything.
// Works on date digits (YYYYMMDD) only, so it needs no time zone maths. The window is padded by
// two days each side to absorb zone differences. When the scan is unsure about a block, it KEEPS it.
import { addDays } from '../../public/js/tz.js';

const digits = (key: string): string => key.replace(/-/g, '');

// A property name, then parameters (a quoted value may hold ":" or ";"), then ":" and the date digits.
const PARAMS = '(?:[^:"\\r\\n]|"[^"\\r\\n]*")*';
const RE_DTSTART = new RegExp('\\nDTSTART' + PARAMS + ':(\\d{8})');
const RE_DTEND = new RegExp('\\nDTEND' + PARAMS + ':(\\d{8})');
const RE_RID = new RegExp('\\nRECURRENCE-ID' + PARAMS + ':(\\d{8})');
const RE_UNTIL = /\nRRULE[^\r\n]*?UNTIL=(\d{8})/;
// Long text we never show (and ical.js would otherwise parse): drop it from the blocks we keep.
const RE_BULK = /\n(?:DESCRIPTION|X-ALT-DESC|ATTACH|COMMENT)[^\n]*(?:\n[ \t][^\n]*)*/g;
const RE_FOLD = /\r?\n[ \t]/g;

export interface PrefilterStats {
  blocks: number;
  kept: number;
  inBytes: number;
  outBytes: number;
}

export interface Prefiltered {
  /** Everything outside the VEVENTs (header, time zones, footer), joined. */
  shell: string;
  /** The VEVENT blocks we kept. */
  blocks: string[];
  /** shell and blocks put back together, in order. */
  text: string;
  stats: PrefilterStats;
}

/**
 * @param text raw ICS
 * @param startKey first home date in the window (YYYY-MM-DD)
 * @param endKey last home date in the window (YYYY-MM-DD)
 */
export function prefilterIcs(text: string, startKey: string, endKey: string): Prefiltered {
  const lo = digits(addDays(startKey, -2));
  const hi = digits(addDays(endKey, 2));
  const loFar = digits(addDays(startKey, -40));
  const out: string[] = [];
  const shell: string[] = [];
  const blocks: string[] = [];
  let pos = 0;
  let count = 0;
  for (;;) {
    const i = text.indexOf('\nBEGIN:VEVENT', pos);
    if (i < 0) break;
    const j = text.indexOf('\nEND:VEVENT', i);
    if (j < 0) break;
    let e = text.indexOf('\n', j + 1);
    if (e < 0) e = text.length;
    count++;
    const block = text.slice(i, e);
    const before = text.slice(pos, i);
    out.push(before);
    shell.push(before);
    if (keep(block, lo, hi, loFar)) {
      const kept = block.replace(RE_BULK, '');
      out.push(kept);
      blocks.push(kept);
    }
    pos = e;
  }
  const tail = text.slice(pos);
  out.push(tail);
  shell.push(tail);
  const result = out.join('');
  return {
    shell: shell.join(''),
    blocks,
    text: result,
    stats: { blocks: count, kept: blocks.length, inBytes: text.length, outBytes: result.length },
  };
}

function keep(raw: string, lo: string, hi: string, loFar: string): boolean {
  // Folded lines are joined first, so a name or a TZID split over two lines is still read.
  const block = raw.replace(RE_FOLD, '');
  const ds = RE_DTSTART.exec(block);
  if (!ds) return true; // unsure: keep (the parser will decide)
  const start = ds[1] as string;
  const rid = RE_RID.exec(block);
  if (rid) {
    const r = rid[1] as string;
    // Overrides: keep when the moved or original slot touches the window.
    return (start >= lo && start <= hi) || (r >= lo && r <= hi);
  }
  if (block.includes('\nSTATUS:CANCELLED')) return false;
  if (block.includes('\nRRULE') || block.includes('\nRDATE')) {
    if (start > hi) return false;
    const u = RE_UNTIL.exec(block);
    if (u && (u[1] as string) < lo) return false;
    return true;
  }
  const de = RE_DTEND.exec(block);
  if (de) {
    const end = de[1] as string;
    return start <= hi && end >= lo;
  }
  // No DTEND (maybe DURATION): allow a long look back.
  return start <= hi && start >= loFar;
}
