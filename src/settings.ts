// Where home is. Set with TIMEZONE, LATITUDE and LONGITUDE (see README). Nothing here is sent to anyone
// without a login, except the rough position that goes to the weather service.
import { DEFAULT_TZ, setTimeZone, TZ } from '../public/js/tz.js';
import type { Env } from './env.js';

/** Central Sydney, only so that a fresh install shows something. */
export const DEFAULT_PLACE = { latitude: -33.87, longitude: 151.21 };

export interface Settings {
  timeZone: string;
  latitude: number;
  longitude: number;
}

const clean = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

function coordinate(v: unknown, limit: number): number | null {
  const s = clean(v);
  if (!/^[+-]?\d{1,3}(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Math.abs(n) <= limit ? n : null;
}

/** Read the settings and switch the time maths to the home zone. Bad values fall back, with a note in the logs. */
export function applySettings(env: Env): Settings {
  const zone = clean(env.TIMEZONE);
  if (!setTimeZone(zone || DEFAULT_TZ)) {
    console.error('TIMEZONE is not a known time zone name. Using the default.');
    setTimeZone(DEFAULT_TZ);
  }
  const timeZone = TZ;
  const latitude = coordinate(env.LATITUDE, 90);
  const longitude = coordinate(env.LONGITUDE, 180);
  const given = clean(env.LATITUDE) !== '' || clean(env.LONGITUDE) !== '';
  if (latitude === null || longitude === null) {
    if (given) console.error('LATITUDE and LONGITUDE must both be plain numbers. Using the default place.');
    return { timeZone, ...DEFAULT_PLACE };
  }
  return { timeZone, latitude, longitude };
}
