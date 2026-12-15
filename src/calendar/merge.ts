// Merge the same meeting showing up on more than one calendar.
import type { NormEvent } from './types.js';

// Words that say little. A match on these alone never merges two events (unless the titles are identical).
const GENERIC = new Set([
  'x', 'with', 'and', 'the', 'a', 'an', 'to', 'of', 'for', 'in', 'on', 'at', 'vs', 'v', 'or',
  'meeting', 'meet', 'lunch', 'dinner', 'breakfast', 'call', 'catch', 'up', 'catchup', 'chat', 'sync',
  'coffee', 'appointment', 'event', 'session', 'check', 'in', 'checkin', 'talk', 'discussion', 'review',
]);

/** Lower-case words of a title, with "pt" expanded to "personal training". */
export function titleWords(title: string): string[] {
  const out: string[] = [];
  for (const w of title.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean)) {
    if (w === 'pt') out.push('personal', 'training');
    else out.push(w);
  }
  return out;
}

/** The words that carry meaning (generic words removed). */
export function titleTokens(title: string): Set<string> {
  return new Set(titleWords(title).filter((w) => !GENERIC.has(w)));
}

/**
 * Same event under two names? Yes when the titles are identical, or when (on meaningful words only)
 * one title's words (two or more) are all inside the other's, or more than half of all distinct words are shared.
 * Generic words (meeting, lunch, call, with ...) never decide this alone.
 */
export function similarTitles(a: string, b: string): boolean {
  const wa = titleWords(a).join(' ');
  const wb = titleWords(b).join(' ');
  if (wa !== '' && wa === wb) return true;
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (ta.size === 0 || tb.size === 0) return false;
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared++;
  if (shared === 0) return false;
  // "Inside the other" needs two words: "Sam" must not swallow "Sam swimming".
  if (Math.min(ta.size, tb.size) >= 2 && (shared === ta.size || shared === tb.size)) return true;
  return shared / (ta.size + tb.size - shared) > 0.5;
}

const KIND_PREF: Record<string, number> = { fam: 0, per: 1, kad: 2 };

export interface Tagged extends NormEvent {
  uid: string;
  cal: number;
}

/** Merge doubles across different calendars. Within one calendar nothing is merged. */
export function mergeEvents(events: Tagged[]): NormEvent[] {
  const buckets = new Map<string, Tagged[]>();
  for (const e of events) {
    const k = e.start + '|' + e.end + '|' + Number(e.allDay);
    const b = buckets.get(k);
    if (b) b.push(e);
    else buckets.set(k, [e]);
  }
  const out: NormEvent[] = [];
  for (const group of buckets.values()) {
    const kept: Tagged[] = [];
    for (const e of group) {
      const hit = kept.findIndex(
        (k) => k.cal !== e.cal && ((e.uid !== '' && k.uid === e.uid) || similarTitles(k.title, e.title)),
      );
      if (hit < 0) {
        kept.push({ ...e });
        continue;
      }
      const k = kept[hit] as Tagged;
      const winner = (KIND_PREF[e.kind] as number) < (KIND_PREF[k.kind] as number) ? e : k;
      const loser = winner === e ? k : e;
      kept[hit] = {
        ...winner,
        detail: winner.detail || loser.detail,
        location: winner.location || loser.location,
        big: winner.big || loser.big,
        birthday: winner.birthday || loser.birthday,
        uid: winner.uid,
        cal: winner.cal,
      };
    }
    for (const k of kept) {
      const { uid: _u, cal: _c, ...rest } = k;
      out.push(rest);
    }
  }
  return out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
}
