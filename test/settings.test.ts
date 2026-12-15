import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateKey, fmtHM, keyToMs, setTimeZone, TZ } from '../public/js/tz.js';
import { parseConfig } from '../src/calendar/index.js';
import { DEFAULT_ZONE } from '../src/calendar/zone.js';
import type { Env } from '../src/env.js';
import { applySettings, DEFAULT_PLACE } from '../src/settings.js';
import { getWeather } from '../src/weather.js';
import { kv } from './helpers/kv.js';

const env = (o: Partial<Env>) => o as Env;
afterEach(() => {
  setTimeZone('Australia/Sydney');
  vi.restoreAllMocks();
});

describe('home settings', () => {
  it('the time zone moves every day and clock helper, including ones used before', () => {
    const t = Date.UTC(2026, 11, 16, 20, 0);
    expect(dateKey(t)).toBe('2026-12-17');
    applySettings(env({ TIMEZONE: 'America/New_York' }));
    expect([TZ, DEFAULT_ZONE]).toEqual(['America/New_York', 'America/New_York']);
    expect([dateKey(t), fmtHM(t)]).toEqual(['2026-12-16', '3:00']);
    expect(keyToMs('2026-12-16')).toBe(Date.UTC(2026, 11, 16, 5));
    expect(keyToMs('2026-07-01')).toBe(Date.UTC(2026, 6, 1, 4));
  });
  it('nothing set gives the defaults, quietly', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(applySettings(env({}))).toEqual({ timeZone: 'Australia/Sydney', ...DEFAULT_PLACE });
    expect(log).not.toHaveBeenCalled();
  });
  it('a wrong zone or position falls back and says so, without repeating the value', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(applySettings(env({ TIMEZONE: 'Mars/Base', LATITUDE: '12&x=1', LONGITUDE: '10' }))).toEqual({ timeZone: 'Australia/Sydney', ...DEFAULT_PLACE });
    expect(applySettings(env({ LATITUDE: '91', LONGITUDE: '10' }))).toMatchObject(DEFAULT_PLACE);
    expect(applySettings(env({ LATITUDE: '51.5' }))).toMatchObject(DEFAULT_PLACE);
    expect(log).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Mars|x=1|51/);
  });
  it('fixes the spelling of a zone and refuses bare offsets', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(applySettings(env({ TIMEZONE: 'europe/london' })).timeZone).toBe('Europe/London');
    expect(applySettings(env({ TIMEZONE: '+10:00' })).timeZone).toBe('Australia/Sydney');
  });
  it('spaces and plus signs are fine', () => {
    expect(applySettings(env({ TIMEZONE: ' Europe/London ', LATITUDE: ' +51.5', LONGITUDE: '-0.12 ' }))).toEqual({ timeZone: 'Europe/London', latitude: 51.5, longitude: -0.12 });
  });
  it('a weather copy for another place is never shown', async () => {
    const store = kv();
    store.store.set('weather:v1', JSON.stringify({ place: 'elsewhere', fetchedAt: 1_800_000_000_000, data: { temp: 1 } }));
    const fail = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await getWeather({ DASH: store as unknown as KVNamespace } as Env, 1_800_000_000_000, { fetchFn: fail });
    expect(s.status).toBe('error');
  });
});

describe('calendar kinds', () => {
  const one = (kind: unknown) => parseConfig(JSON.stringify({ calendars: [{ kind, url: 'https://x.test/a' }] })).calendars[0]!.kind;
  it('plain words and the old short codes both work', () => {
    expect(['work', 'Family', ' personal ', 'kad', 'fam', 'per'].map(one)).toEqual(['kad', 'fam', 'per', 'kad', 'fam', 'per']);
    for (const bad of ['other', 'constructor', '', null, 3]) expect(() => one(bad)).toThrow(/work, family or personal/);
  });
});
