// Weather from Open-Meteo (CC BY 4.0, no key) for the home position, cached about 10 minutes in KV.
import { localToMs } from '../public/js/tz.js';
import { errorCode, FeedError } from './calendar/feed.js';
import type { Env } from './env.js';
import { applySettings, type Settings } from './settings.js';

export function weatherUrl(p: Settings): string {
  return (
    'https://api.open-meteo.com/v1/forecast?latitude=' + p.latitude + '&longitude=' + p.longitude +
    '&current=temperature_2m,weather_code,is_day,apparent_temperature,dew_point_2m,wind_speed_10m' +
    '&hourly=uv_index,temperature_2m,apparent_temperature,dew_point_2m,wind_speed_10m' +
    '&daily=temperature_2m_max,temperature_2m_min,uv_index_max,sunrise,sunset' +
    // Three days, so "tomorrow" is still in the copy we hold just after midnight.
    '&timezone=' + encodeURIComponent(p.timeZone) + '&forecast_days=3'
  );
}

export const WEATHER_TTL_MS = 10 * 60000;
const KEY = 'weather:v1';

/** The "how it feels" inputs for one moment. */
export interface FeelInputs {
  temp: number;
  apparent: number | null;
  dew: number | null;
  wind: number | null;
}

export interface WeatherData {
  temp: number;
  /** Words-only inputs. Missing in records cached before they were added. */
  apparent?: number | null;
  dew?: number | null;
  wind?: number | null;
  code: number;
  observedAt: number;
  daily: {
    date: string;
    max: number;
    min: number;
    uvMax: number;
    sunrise: number | null;
    sunset: number | null;
    /** Conditions in the day's warmest hour. Missing in records cached before it was added. */
    atMax?: FeelInputs | null;
  }[];
  hourly: { t: number; uv: number }[];
}

export interface Section<T> {
  status: 'ok' | 'stale' | 'error' | 'not_connected' | 'empty';
  updatedAt: number | null;
  data?: T;
}

/** "2026-12-16T13:00" (home wall clock) to an instant. */
export function localIso(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
  if (!m) return null;
  return localToMs(+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!);
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** What it is like in the warmest hour of a day ("2026-12-17"). null when there are no hourly temperatures. */
function warmestHour(hourly: any, date: string): FeelInputs | null {
  let best: FeelInputs | null = null;
  for (let i = 0; i < hourly.time.length; i++) {
    if (!String(hourly.time[i]).startsWith(date)) continue;
    const temp = num(hourly.temperature_2m?.[i]);
    if (temp === null || (best && temp <= best.temp)) continue;
    best = {
      temp,
      apparent: num(hourly.apparent_temperature?.[i]),
      dew: num(hourly.dew_point_2m?.[i]),
      wind: num(hourly.wind_speed_10m?.[i]),
    };
  }
  return best;
}

/** Turn the Open-Meteo reply into our shape. Throws when something we need is missing. */
export function normaliseWeather(raw: unknown): WeatherData {
  const r = raw as any;
  const temp = num(r?.current?.temperature_2m);
  const code = num(r?.current?.weather_code);
  const observedAt = localIso(r?.current?.time);
  const times: unknown[] = r?.hourly?.time;
  const uvs: unknown[] = r?.hourly?.uv_index;
  const d = r?.daily;
  if (temp === null || code === null || observedAt === null) throw new Error('weather: current missing');
  if (!Array.isArray(times) || !Array.isArray(uvs) || times.length !== uvs.length || times.length === 0) throw new Error('weather: hourly missing');
  if (!d || !Array.isArray(d.time)) throw new Error('weather: daily missing');
  const hourly: WeatherData['hourly'] = [];
  for (let i = 0; i < times.length; i++) {
    const t = localIso(times[i]);
    const uv = num(uvs[i]);
    if (t !== null) hourly.push({ t, uv: uv ?? 0 });
  }
  const daily: WeatherData['daily'] = [];
  for (let i = 0; i < d.time.length; i++) {
    daily.push({
      date: String(d.time[i]),
      max: num(d.temperature_2m_max?.[i]) ?? NaN,
      min: num(d.temperature_2m_min?.[i]) ?? NaN,
      uvMax: num(d.uv_index_max?.[i]) ?? 0,
      sunrise: localIso(d.sunrise?.[i]),
      sunset: localIso(d.sunset?.[i]),
      atMax: warmestHour(r.hourly, String(d.time[i])),
    });
  }
  if (daily.length === 0 || !Number.isFinite(daily[0]!.max)) throw new Error('weather: daily empty');
  return {
    temp,
    apparent: num(r.current.apparent_temperature),
    dew: num(r.current.dew_point_2m),
    wind: num(r.current.wind_speed_10m),
    code,
    observedAt,
    daily,
    hourly,
  };
}

interface Cached {
  /** Where the copy is for. A copy for another place is not used. */
  place?: string;
  fetchedAt: number;
  data: WeatherData;
}

const placeOf = (p: Settings): string => p.latitude + ',' + p.longitude + ',' + p.timeZone;

async function refreshWeather(env: Env, home: Settings, now: number, dev: boolean, fetchFn: typeof fetch): Promise<WeatherData> {
  const url = (dev && env.DEV_WEATHER_URL) || weatherUrl(home);
  let res: Response;
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
  } catch (e) {
    throw new FeedError(errorCode(e) === 'timeout' ? 'timeout' : 'network');
  }
  if (!res.ok) throw new FeedError('http');
  let data: WeatherData;
  try {
    data = normaliseWeather(await res.json());
  } catch {
    throw new FeedError('parse');
  }
  try {
    await env.DASH.put(KEY, JSON.stringify({ place: placeOf(home), fetchedAt: now, data } satisfies Cached), { expirationTtl: 7 * 86400 });
  } catch {
    /* cache write failed: still serve the fresh data */
  }
  return data;
}

export interface WeatherOptions {
  /** True only when the request host is localhost (decided by the Worker). */
  dev?: boolean;
  /** When given, an old copy is answered at once and refreshed in the background. */
  ctx?: { waitUntil(p: Promise<unknown>): void };
  fetchFn?: typeof fetch;
}

/** Answers from KV first. With a copy in hand, a refresh runs in ctx.waitUntil and never holds the reply. */
export async function getWeather(env: Env, now: number, opts: WeatherOptions = {}): Promise<Section<WeatherData>> {
  const { dev = false, ctx, fetchFn = fetch } = opts;
  const home = applySettings(env);
  let cached: Cached | null = null;
  try {
    cached = (await env.DASH.get(KEY, 'json')) as Cached | null;
  } catch {
    cached = null;
  }
  if (cached && cached.place !== placeOf(home)) cached = null;
  if (cached && cached.data && now - cached.fetchedAt < WEATHER_TTL_MS) {
    return { status: 'ok', updatedAt: cached.fetchedAt, data: cached.data };
  }
  const attempt = refreshWeather(env, home, now, dev, fetchFn);
  if (cached && cached.data && ctx) {
    ctx.waitUntil(attempt.catch((e) => console.error('weather refresh failed:', errorCode(e))));
    return { status: 'stale', updatedAt: cached.fetchedAt, data: cached.data };
  }
  try {
    return { status: 'ok', updatedAt: now, data: await attempt };
  } catch (e) {
    console.error('weather refresh failed:', errorCode(e));
    if (cached && cached.data) return { status: 'stale', updatedAt: cached.fetchedAt, data: cached.data };
    return { status: 'error', updatedAt: null };
  }
}
