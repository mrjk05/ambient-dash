// Weather rules: UV interpolation, bands, bars, forward lines. Pure functions.
// Input shape (from /api/data weather section):
//   { temp, code, daily:[{date,max,min,uvMax,sunrise,sunset,atMax}], hourly:[{t,uv}] }   (t, sunrise, sunset = ms)
//   atMax = { temp, apparent, dew, wind } in the day's warmest hour
import { addDays, dateKey, fmt12, keyToMs } from './tz.js';

export const FIRST_HOUR = 6;
export const LAST_HOUR = 19;
export const BAR_COUNT = LAST_HOUR - FIRST_HOUR + 1;
const HOUR = 3600000;

/** WHO bands, by the rounded UV number. */
export function bandOf(n) {
  if (n >= 11) return { key: 'ext', name: 'Extreme' };
  if (n >= 8) return { key: 'vhigh', name: 'Very high' };
  if (n >= 6) return { key: 'high', name: 'High' };
  if (n >= 3) return { key: 'mod', name: 'Moderate' };
  return { key: 'low', name: 'Low' };
}

/** Linear interpolation between hourly points. null when the time is outside the data. */
export function uvAt(hourly, ms) {
  if (!Array.isArray(hourly) || hourly.length === 0) return null;
  if (ms < hourly[0].t || ms > hourly[hourly.length - 1].t) return null;
  for (let i = 0; i < hourly.length - 1; i++) {
    const a = hourly[i];
    const b = hourly[i + 1];
    if (ms >= a.t && ms <= b.t) {
      const f = b.t === a.t ? 0 : (ms - a.t) / (b.t - a.t);
      return a.uv + (b.uv - a.uv) * f;
    }
  }
  return null;
}

/** Hourly points for one home date. */
function pointsForDay(hourly, key) {
  const start = keyToMs(key);
  const end = keyToMs(addDays(key, 1));
  return hourly.filter((p) => p.t >= start && p.t < end);
}

/** One bar per hour, FIRST_HOUR to LAST_HOUR, for one home date. null when an hour is missing. */
function barsForDay(hourly, key) {
  const base = keyToMs(key);
  const bars = [];
  for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
    const p = hourly.find((x) => x.t === base + h * HOUR) || hourly.find((x) => Math.abs(x.t - (base + h * HOUR)) < 1800000);
    if (!p) return null;
    bars.push({ hour: h, uv: Math.max(0, p.uv), band: bandOf(Math.round(p.uv)).key });
  }
  return bars;
}

/** The point with the highest UV (the first one, when several are equal). */
const peakOf = (pts) => pts.reduce((a, b) => (b.uv > a.uv ? b : a));

/** Last time UV crosses below 3 (and the first time it goes up to 3), interpolated. */
export function protection(hourly, key) {
  const pts = pointsForDay(hourly, key);
  const max = pts.reduce((m, p) => Math.max(m, p.uv), 0);
  if (pts.length === 0 || max < 3) return { needed: false, start: null, end: null };
  let start = null;
  let end = null;
  if (pts[0].uv >= 3) start = pts[0].t;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a.uv < 3 && b.uv >= 3 && start === null) start = Math.round(a.t + ((3 - a.uv) / (b.uv - a.uv)) * (b.t - a.t));
    if (a.uv >= 3 && b.uv < 3) end = Math.round(a.t + ((a.uv - 3) / (a.uv - b.uv)) * (b.t - a.t));
  }
  if (end === null) end = pts[pts.length - 1].t;
  return { needed: true, start, end };
}

/**
 * Everything the Weather page needs, for a given instant.
 * @returns {null | {
 *   mode:'today'|'tomorrow', dateKey:string, uvNow:number, band:{key:string,name:string},
 *   bars:{hour:number,uv:number,band:string}[], marker:number|null,
 *   lines:string[], noProtection:boolean }}
 */
export function uvView(weather, nowMs) {
  if (!weather || !Array.isArray(weather.hourly) || !Array.isArray(weather.daily)) return null;
  const todayKey = dateKey(nowMs);
  const today = weather.daily.find((d) => d.date === todayKey);
  let mode = 'today';
  let key = todayKey;
  if (today && Number.isFinite(today.sunset) && nowMs >= today.sunset) {
    mode = 'tomorrow';
    key = addDays(todayKey, 1);
  }
  const base = keyToMs(key);
  const bars = barsForDay(weather.hourly, key);
  if (!bars) return null;
  const raw = uvAt(weather.hourly, nowMs);
  const uvRaw = raw === null ? 0 : Math.max(0, raw);
  const uvNow = Math.round(uvRaw);
  const band = bandOf(uvNow);
  let marker = null;
  if (mode === 'today') {
    const idx = Math.round((nowMs - base) / HOUR) - FIRST_HOUR;
    if (idx >= 0 && idx < BAR_COUNT) {
      marker = idx;
      // The highlighted bar shows the interpolated "now" value, so number, band and bar agree.
      bars[idx] = { hour: bars[idx].hour, uv: uvRaw, band: band.key };
    }
  }
  const pts = pointsForDay(weather.hourly, key);
  const lines = [];
  const prot = protection(weather.hourly, key);
  if (!prot.needed) {
    lines.push(mode === 'tomorrow' ? 'Tomorrow: UV stays low' : 'UV stays low');
    lines.push('No sun protection needed');
  } else {
    const peak = peakOf(pts);
    const pv = Math.round(peak.uv);
    const past = mode === 'today' && nowMs > peak.t;
    lines.push((mode === 'tomorrow' ? 'Tomorrow peaks ' : past ? 'Peaked ' : 'Peaks ') + pv + ' at ' + fmt12(peak.t));
    if (mode === 'tomorrow') {
      lines.push('Cover up ' + fmt12(/** @type {number} */ (prot.start)) + ' to ' + fmt12(/** @type {number} */ (prot.end)));
    } else if (nowMs >= /** @type {number} */ (prot.end)) {
      lines.push('Sun protection ended ' + fmt12(/** @type {number} */ (prot.end)));
    } else if (nowMs < /** @type {number} */ (prot.start)) {
      lines.push('Cover up ' + fmt12(/** @type {number} */ (prot.start)) + ' to ' + fmt12(/** @type {number} */ (prot.end)));
    } else {
      lines.push('Sun protection until ' + fmt12(/** @type {number} */ (prot.end)));
    }
  }
  return { mode, dateKey: key, uvNow, band, bars, marker, lines, noProtection: !prot.needed };
}

/**
 * Everything the Tomorrow page needs. null when the data does not have tomorrow's high.
 * feel = inputs for feelPhrase: the high itself, and the rest from tomorrow's warmest hour (so the words match the high).
 * uv is null when the hours are missing.
 * @returns {null | {
 *   high:number, feel:{t:number,a:number,d:number,w:number}|null,
 *   uv:null|{ mode:'day', bars:{hour:number,uv:number,band:string}[], marker:null, peak:number, band:{key:string,name:string} } }}
 */
export function tomorrowView(weather, nowMs) {
  if (!weather || !Array.isArray(weather.daily)) return null;
  const key = addDays(dateKey(nowMs), 1);
  const day = weather.daily.find((d) => d.date === key);
  if (!day || !Number.isFinite(day.max)) return null;
  const m = day.atMax;
  const hourly = Array.isArray(weather.hourly) ? weather.hourly : [];
  const bars = barsForDay(hourly, key);
  let uv = null;
  if (bars) {
    const peak = Math.round(peakOf(pointsForDay(hourly, key)).uv);
    uv = { mode: 'day', bars, marker: null, peak, band: bandOf(peak) };
  }
  return { high: day.max, feel: m ? { t: day.max, a: m.apparent, d: m.dew, w: m.wind } : null, uv };
}

/** Condition text and icon key from a WMO weather code. */
export function describe(code, isDay) {
  const c = Number(code);
  if (c === 0) return isDay ? { text: 'Sunny', icon: 'sun' } : { text: 'Clear', icon: 'moon' };
  if (c === 1) return isDay ? { text: 'Mostly sunny', icon: 'partly' } : { text: 'Mostly clear', icon: 'moon' };
  if (c === 2) return { text: 'Partly cloudy', icon: 'partly' };
  if (c === 3) return { text: 'Cloudy', icon: 'cloud' };
  if (c === 45 || c === 48) return { text: 'Fog', icon: 'fog' };
  if (c >= 51 && c <= 57) return { text: 'Drizzle', icon: 'rain' };
  if (c >= 61 && c <= 67) return { text: 'Rain', icon: 'rain' };
  if (c >= 71 && c <= 77) return { text: 'Snow', icon: 'snow' };
  if (c >= 80 && c <= 82) return { text: 'Showers', icon: 'rain' };
  if (c === 85 || c === 86) return { text: 'Snow showers', icon: 'snow' };
  if (c >= 95 && c <= 99) return { text: 'Thunderstorms', icon: 'storm' };
  return { text: 'Unknown', icon: 'cloud' };
}

/** Is it daytime at this instant, by today's sunrise and sunset? */
export function isDayAt(weather, nowMs) {
  const d = weather && Array.isArray(weather.daily) ? weather.daily.find((x) => x.date === dateKey(nowMs)) : null;
  if (!d || !Number.isFinite(d.sunrise) || !Number.isFinite(d.sunset)) return true;
  return nowMs >= d.sunrise && nowMs < d.sunset;
}

/** Weather older than this is not shown as "current". */
export const WEATHER_MAX_AGE_MS = 3 * 3600000;

/** Can we show this weather section as current? (has data, and is not older than 3 hours) */
export function weatherUsable(section, nowMs) {
  if (!section || !section.data || !Number.isFinite(section.updatedAt)) return false;
  return nowMs - section.updatedAt <= WEATHER_MAX_AGE_MS;
}

/** Today's daily entry, by date. null when the data does not have today. */
export function todayEntry(weather, nowMs) {
  const key = dateKey(nowMs);
  return weather && Array.isArray(weather.daily) ? weather.daily.find((d) => d.date === key) || null : null;
}
