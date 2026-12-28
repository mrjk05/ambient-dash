import { describe, expect, it } from 'vitest';
import { todayEntry, tomorrowView, weatherUsable, WEATHER_MAX_AGE_MS, bandOf, describe as describeCode, protection, uvAt, uvView } from '../public/js/weather-calc.js';
import { addDays, keyToMs, localToMs } from '../public/js/tz.js';
import { getWeather, normaliseWeather, weatherUrl } from '../src/weather.js';
import type { Env } from '../src/env.js';
import { kv } from './helpers/kv.js';

const TODAY = '2026-12-16';
const TOMORROW = addDays(TODAY, 1);
// A summer day: UV by hour from 0 to 23.
const SHAPE = [0, 0, 0, 0, 0, 0.1, 0.4, 1.2, 2.5, 4.8, 7.1, 9.0, 10.6, 10.2, 8.4, 6.0, 3.6, 1.8, 0.6, 0.1, 0, 0, 0, 0];
function hourly(key: string, shape = SHAPE) {
  return shape.map((uv, h) => ({ t: keyToMs(key) + h * 3600000, uv }));
}
const weather = (shapeToday = SHAPE, shapeTomorrow = SHAPE) => ({
  temp: 24.4,
  code: 0,
  observedAt: localToMs(2026, 12, 16, 11, 0),
  daily: [
    { date: TODAY, max: 27, min: 18, uvMax: 10.6, sunrise: localToMs(2026, 12, 16, 5, 41), sunset: localToMs(2026, 12, 16, 19, 56) },
    { date: TOMORROW, max: 29, min: 19, uvMax: 10.6, sunrise: localToMs(2026, 12, 17, 5, 42), sunset: localToMs(2026, 12, 17, 19, 57) },
  ],
  hourly: [...hourly(TODAY, shapeToday), ...hourly(TOMORROW, shapeTomorrow)],
});
const at = (h: number, mi = 0) => localToMs(2026, 12, 16, h, mi);

describe('uv interpolation', () => {
  it('interpolates between hours', () => {
    const h = weather().hourly;
    expect(uvAt(h, at(12))).toBeCloseTo(10.6);
    expect(uvAt(h, at(12, 30))).toBeCloseTo((10.6 + 10.2) / 2);
    expect(uvAt(h, at(10, 15))).toBeCloseTo(7.1 + (9.0 - 7.1) * 0.25);
    expect(uvAt([], at(12))).toBeNull();
    expect(uvAt(h, at(12) - 10 * 86400000)).toBeNull();
  });
  it('bands follow the rounded number', () => {
    expect(bandOf(0).name).toBe('Low');
    expect(bandOf(2).key).toBe('low');
    expect(bandOf(3).key).toBe('mod');
    expect(bandOf(5).key).toBe('mod');
    expect(bandOf(6).key).toBe('high');
    expect(bandOf(7).key).toBe('high');
    expect(bandOf(8).name).toBe('Very high');
    expect(bandOf(10).key).toBe('vhigh');
    expect(bandOf(11).name).toBe('Extreme');
  });
  it('number, band and highlighted bar agree', () => {
    for (const [h, m] of [[9, 20], [10, 40], [12, 30], [12, 5], [15, 10], [17, 50], [8, 0]] as [number, number][]) {
      const v = uvView(weather(), at(h, m))!;
      expect(v.mode).toBe('today');
      expect(v.marker).not.toBeNull();
      const bar = v.bars[v.marker!]!;
      expect(Math.round(bar.uv)).toBe(v.uvNow);
      expect(bar.band).toBe(v.band.key);
      expect(bandOf(v.uvNow).key).toBe(v.band.key);
      expect(v.bars[v.marker!]!.hour).toBe(Math.round(h + m / 60));
    }
  });
  it('shows 12:30 as the average of two hours', () => {
    const v = uvView(weather(), at(12, 30))!;
    expect(v.uvNow).toBe(10);
    expect(v.band.name).toBe('Very high');
  });
});

describe('forward lines', () => {
  it('says when UV peaks and when sun protection ends (interpolated)', () => {
    const v = uvView(weather(), at(11, 0))!;
    expect(v.lines[0]).toBe('Peaks 11 at 12 PM');
    // UV crosses below 3 between 4 PM (3.6) and 5 PM (1.8): 4:20 PM.
    expect(v.lines[1]).toBe('Sun protection until 4:20 PM');
    const p = protection(weather().hourly, TODAY);
    expect(p.needed).toBe(true);
    expect(p.end).toBe(at(16, 20));
    expect(p.start).toBeGreaterThan(at(8, 0));
    expect(p.start).toBeLessThan(at(9, 0));
  });
  it('before the window starts and after it ends', () => {
    expect(uvView(weather(), at(7, 0))!.lines[1]).toMatch(/^Cover up \d+:?\d* AM to 4:20 PM$/);
    const late = uvView(weather(), at(18, 30))!;
    expect(late.lines[0]).toBe('Peaked 11 at 12 PM');
    expect(late.lines[1]).toBe('Sun protection ended 4:20 PM');
  });
  it('says no protection needed when UV never reaches 3', () => {
    const dull = SHAPE.map((x) => Math.min(x, 2.4));
    const v = uvView(weather(dull, dull), at(12))!;
    expect(v.noProtection).toBe(true);
    expect(v.lines).toContain('No sun protection needed');
  });
});

describe('low UV', () => {
  it('zero UV reads as 0, Low, with a stub bar', () => {
    const zero = SHAPE.map(() => 0);
    const v = uvView(weather(zero, zero), at(12))!;
    expect(v.uvNow).toBe(0);
    expect(v.band).toEqual({ key: 'low', name: 'Low' });
    expect(v.bars.every((b) => b.uv === 0)).toBe(true);
    expect(v.noProtection).toBe(true);
  });
});

describe('after sunset', () => {
  it('switches to tomorrow and says so, with no NOW marker', () => {
    const tomorrow = SHAPE.map((x) => x * 0.8);
    const v = uvView(weather(SHAPE, tomorrow), at(21, 0))!;
    expect(v.mode).toBe('tomorrow');
    expect(v.dateKey).toBe(TOMORROW);
    expect(v.marker).toBeNull();
    expect(v.lines[0]).toMatch(/^Tomorrow peaks \d+ at \d+ [AP]M$/);
    expect(v.lines[1]).toMatch(/^Cover up \d+(:\d\d)? [AP]M to \d+(:\d\d)? [AP]M$/);
    expect(v.bars[6]!.uv).toBeCloseTo(10.6 * 0.8);
    expect(v.uvNow).toBe(0);
  });
  it('flips at the minute of sunset', () => {
    expect(uvView(weather(), at(19, 55))!.mode).toBe('today');
    expect(uvView(weather(), at(19, 56))!.mode).toBe('tomorrow');
  });
  it('returns null when the data does not cover the day', () => {
    expect(uvView(weather(), localToMs(2026, 12, 25, 12, 0))).toBeNull();
    expect(uvView(null, at(12))).toBeNull();
  });
});

describe('tomorrow page', () => {
  const atMax = { temp: 28.8, apparent: 31, dew: 19, wind: 12 };
  const withFeel = (shape = SHAPE) => {
    const w = weather(SHAPE, shape);
    return { ...w, daily: w.daily.map((d) => (d.date === TOMORROW ? { ...d, atMax } : d)) };
  };
  it('has tomorrow\'s high, feel inputs, bars and UV peak, at any time of day', () => {
    for (const now of [at(0, 1), at(12), at(21), at(23, 59)]) {
      const v = tomorrowView(withFeel(SHAPE.map((x) => x * 0.5)), now)!;
      expect(v.high).toBe(29);
      // T is the high on the screen, not the hourly 28.8, so number and words agree.
      expect(v.feel).toEqual({ t: 29, a: 31, d: 19, w: 12 });
      expect(v.uv!.bars).toHaveLength(14);
      expect(v.uv!.bars[6]!.uv).toBeCloseTo(5.3);
      expect(v.uv!.marker).toBeNull();
      expect([v.uv!.peak, v.uv!.band.name]).toEqual([5, 'Moderate']);
    }
  });
  it('without feel inputs (an old cached copy) there is still a high', () => {
    expect(tomorrowView(weather(), at(12))).toMatchObject({ high: 29, feel: null });
  });
  it('without tomorrow\'s hours there is no chart; without tomorrow\'s high there is no page', () => {
    const w = withFeel();
    expect(tomorrowView({ ...w, hourly: hourly(TODAY) }, at(12))).toMatchObject({ high: 29, uv: null });
    expect(tomorrowView({ ...w, daily: w.daily.slice(0, 1) }, at(12))).toBeNull();
    expect(tomorrowView({ ...w, daily: w.daily.map((d) => ({ ...d, max: null })) }, at(12))).toBeNull();
    expect(tomorrowView(null, at(12))).toBeNull();
  });
});

describe('conditions', () => {
  it('maps codes', () => {
    expect(describeCode(0, true)).toEqual({ text: 'Sunny', icon: 'sun' });
    expect(describeCode(0, false).icon).toBe('moon');
    expect(describeCode(3, true).text).toBe('Cloudy');
    expect(describeCode(63, true).icon).toBe('rain');
    expect(describeCode(95, true).icon).toBe('storm');
  });
});

describe('open-meteo handling', () => {
  const raw = {
    current: { time: '2026-12-16T11:00', temperature_2m: 24.4, weather_code: 0, is_day: 1, apparent_temperature: 25.1, dew_point_2m: 12.3, wind_speed_10m: 14.2 },
    hourly: { time: ['2026-12-16T00:00', '2026-12-16T01:00'], uv_index: [0, null] },
    daily: { time: ['2026-12-16'], temperature_2m_max: [27], temperature_2m_min: [18], uv_index_max: [10.6], sunrise: ['2026-12-16T05:41'], sunset: ['2026-12-16T19:56'] },
  };
  it('asks for the home position and zone, no humidity', () => {
    const url = weatherUrl({ latitude: 51.5, longitude: -0.12, timeZone: 'Europe/London' });
    expect(url).toContain('latitude=51.5&longitude=-0.12&');
    expect(url).toContain('timezone=Europe%2FLondon');
    expect(url).toContain('apparent_temperature,dew_point_2m,wind_speed_10m');
    expect(url).not.toMatch(/relative_humidity/);
  });
  it('normalises into instants', () => {
    const w = normaliseWeather(raw);
    expect(w.temp).toBe(24.4);
    expect([w.apparent, w.dew, w.wind]).toEqual([25.1, 12.3, 14.2]);
    const old = normaliseWeather({ ...raw, current: { time: '2026-12-16T11:00', temperature_2m: 24.4, weather_code: 0 } });
    expect([old.apparent, old.dew, old.wind]).toEqual([null, null, null]);
    expect(w.hourly[0]!.t).toBe(localToMs(2026, 12, 16, 0));
    expect(w.hourly[1]!.uv).toBe(0);
    expect(w.daily[0]!.sunset).toBe(localToMs(2026, 12, 16, 19, 56));
    expect(() => normaliseWeather({})).toThrow();
  });
  it('asks for three days, so tomorrow is known just after midnight', () => {
    const url = new URL(weatherUrl({ latitude: 51.5, longitude: -0.12, timeZone: 'Europe/London' }));
    expect(url.searchParams.get('forecast_days')).toBe('3');
    expect(url.searchParams.get('hourly')).toBe('uv_index,temperature_2m,apparent_temperature,dew_point_2m,wind_speed_10m');
  });
  it('keeps the conditions of each day\'s warmest hour', () => {
    const w = normaliseWeather({
      ...raw,
      hourly: {
        time: ['2026-12-16T13:00', '2026-12-16T14:00', '2026-12-17T13:00', '2026-12-17T14:00', '2026-12-17T15:00'],
        uv_index: [9, 8, 9, 8, 6],
        temperature_2m: [27, 26, 27.5, 29, null],
        apparent_temperature: [28, 27, 29, 32, 40],
        dew_point_2m: [12, 12, 18, null, 25],
        wind_speed_10m: [10, 11, 12, 0, 14],
      },
      daily: { ...raw.daily, time: ['2026-12-16', '2026-12-17', '2026-12-18'], temperature_2m_max: [27, 29, 30] },
    });
    expect(w.daily.map((d) => d.atMax)).toEqual([
      { temp: 27, apparent: 28, dew: 12, wind: 10 },
      { temp: 29, apparent: 32, dew: null, wind: 0 },
      null,
    ]);
    expect(normaliseWeather(raw).daily[0]!.atMax).toBeNull();
  });
  it('caches 10 minutes, then serves the last good copy marked stale', async () => {
    const store = kv();
    const env = { DASH: store as unknown as KVNamespace } as Env;
    let calls = 0;
    let fail = false;
    const f = (async () => (calls++, fail ? new Response('no', { status: 503 }) : new Response(JSON.stringify(raw)))) as unknown as typeof fetch;
    const t0 = 1_800_000_000_000;
    expect((await getWeather(env, t0, { fetchFn: f })).status).toBe('ok');
    expect((await getWeather(env, t0 + 5 * 60000, { fetchFn: f })).status).toBe('ok');
    expect(calls).toBe(1);
    fail = true;
    const s = await getWeather(env, t0 + 11 * 60000, { fetchFn: f });
    expect(calls).toBe(2);
    expect(s.status).toBe('stale');
    expect(s.updatedAt).toBe(t0);
    expect(s.data!.temp).toBe(24.4);
    const none = await getWeather({ DASH: kv() as unknown as KVNamespace } as Env, t0, { fetchFn: f });
    expect(none.status).toBe('error');
  });
});

describe('weather freshness and today entry', () => {
  const NOWMS = localToMs(2026, 12, 16, 12, 0);
  it('high and low come from the entry with today\'s date, not the first one', () => {
    const w = { daily: [{ date: '2026-12-15', max: 20, min: 10 }, { date: '2026-12-16', max: 31, min: 18 }] };
    expect(todayEntry(w, NOWMS)).toEqual({ date: '2026-12-16', max: 31, min: 18 });
    expect(todayEntry({ daily: [{ date: '2026-12-15', max: 20, min: 10 }] }, NOWMS)).toBeNull();
    expect(todayEntry(null, NOWMS)).toBeNull();
  });
  it('weather older than 3 hours is not usable', () => {
    const sec = (age: number) => ({ status: 'stale', updatedAt: NOWMS - age, data: {} });
    expect(weatherUsable(sec(WEATHER_MAX_AGE_MS), NOWMS)).toBe(true);
    expect(weatherUsable(sec(WEATHER_MAX_AGE_MS + 1), NOWMS)).toBe(false);
    expect(weatherUsable({ status: 'error', updatedAt: null }, NOWMS)).toBe(false);
  });
});

describe('weather section answers from KV first', () => {
  const raw = {
    current: { time: '2026-12-16T11:00', temperature_2m: 24.4, weather_code: 0, is_day: 1, apparent_temperature: 25.1, dew_point_2m: 12.3, wind_speed_10m: 14.2 },
    hourly: { time: ['2026-12-16T00:00', '2026-12-16T01:00'], uv_index: [0, null] },
    daily: { time: ['2026-12-16'], temperature_2m_max: [27], temperature_2m_min: [18], uv_index_max: [10.6], sunrise: ['2026-12-16T05:41'], sunset: ['2026-12-16T19:56'] },
  };
  const t0 = 1_800_000_000_000;
  const good = { place: '-33.87,151.21,Australia/Sydney', fetchedAt: t0, data: normaliseWeather(raw) };
  it('with a copy in hand, an old copy is answered at once and refreshed in waitUntil', async () => {
    const store = kv();
    store.store.set('weather:v1', JSON.stringify(good));
    const env = { DASH: store as unknown as KVNamespace } as Env;
    let fetched = 0;
    const f = (async () => (fetched++, new Response(JSON.stringify(raw)))) as unknown as typeof fetch;
    const pending: Promise<unknown>[] = [];
    const s = await getWeather(env, t0 + 20 * 60000, { fetchFn: f, ctx: { waitUntil: (p) => void pending.push(p) } });
    expect(s.status).toBe('stale');
    expect(s.updatedAt).toBe(t0);
    await Promise.all(pending);
    expect(pending).toHaveLength(1);
    expect(fetched).toBe(1);
  });
  it('a failing refresh never logs the error text', async () => {
    const store = kv();
    const env = { DASH: store as unknown as KVNamespace } as Env;
    const logs: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void logs.push(a.join(' '));
    try {
      const f = (async () => {
        throw new TypeError('fetch failed https://api.example/secret?token=abc');
      }) as unknown as typeof fetch;
      const s = await getWeather(env, t0, { fetchFn: f });
      expect(s.status).toBe('error');
    } finally {
      console.error = orig;
    }
    expect(logs.join('\n')).not.toContain('secret');
    expect(logs.join('\n')).not.toContain('token');
  });
});
