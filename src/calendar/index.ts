// Calendar config and window. The fetching, parsing and storing live in store.ts (Durable Object).
import { addDays, dateKey, keyToMs, weekStartKey } from '../../public/js/tz.js';
import type { CalendarConfig, Kind } from './types.js';

export const CAL_TTL_MS = 10 * 60000;
/** The words people write in CALENDARS, and the short codes used inside. The codes still work too. */
const KINDS: Record<string, Kind> = { work: 'kad', family: 'fam', personal: 'per', kad: 'kad', fam: 'fam', per: 'per' };
const kindOf = (v: unknown): Kind | undefined => (typeof v === 'string' && Object.hasOwn(KINDS, v.trim().toLowerCase()) ? KINDS[v.trim().toLowerCase()] : undefined);

/** Monday of this week to 8 days ahead (inclusive), home days. */
export function windowFor(nowMs: number): { startKey: string; endKey: string; winStart: number; winEnd: number } {
  const today = dateKey(nowMs);
  const startKey = weekStartKey(today);
  const endKey = addDays(today, 8);
  return { startKey, endKey, winStart: keyToMs(startKey), winEnd: keyToMs(addDays(endKey, 1)) };
}

export class ConfigError extends Error {}

/** Check the CALENDARS secret. Error text never repeats the secret. */
export function parseConfig(raw: string, allowHttp = false): CalendarConfig {
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError('CALENDARS is not valid JSON');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.calendars)) throw new ConfigError('CALENDARS needs a "calendars" list');
  const me = Array.isArray(data.me) ? data.me.filter((x: unknown): x is string => typeof x === 'string').map((x: string) => x.trim().toLowerCase()) : [];
  const calendars = data.calendars.map((c: any, i: number) => {
    if (!c || typeof c.url !== 'string' || !kindOf(c.kind)) throw new ConfigError(`CALENDARS entry ${i + 1} needs a url and a kind (work, family or personal)`);
    const url = c.url.trim().replace(/^webcal:\/\//i, 'https://');
    if (!/^https:\/\//i.test(url) && !(allowHttp && /^http:\/\//i.test(url))) throw new ConfigError(`CALENDARS entry ${i + 1}: only https URLs are allowed`);
    try {
      new URL(url);
    } catch {
      throw new ConfigError(`CALENDARS entry ${i + 1}: bad URL`);
    }
    return { name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 40) : '', kind: kindOf(c.kind) as Kind, url };
  });
  return { me, calendars };
}

/** SHA-256 hex of kind + URL. The store key, so the URL itself is never stored and a changed link is a new calendar. */
export async function calendarHash(kind: string, url: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(kind + '\n' + url)));
  let s = '';
  for (const b of d) s += b.toString(16).padStart(2, '0');
  return s;
}
