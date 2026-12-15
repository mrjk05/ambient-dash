// Theme rule: E-ink from sunrise to sunset, Slate from sunset to sunrise (times come from the weather data).
// Pure functions. Decided on the device every minute from the data already loaded.
import { dateKey, minutesOfDay } from './tz.js';

export const DEFAULT_RISE_MIN = 6 * 60;       // 6:00
export const DEFAULT_SET_MIN = 19 * 60 + 30;  // 19:30

/**
 * Sunrise and sunset as home clock minutes.
 * Uses today's entry when we have it. Otherwise reuses the clock times of the newest entry we know
 * (old data). With nothing at all, falls back to 6:00 and 19:30.
 * @param {{date:string,sunrise:number|null,sunset:number|null}[]|null|undefined} daily
 * @param {number} nowMs
 * @param {{riseMin:number,setMin:number}|null} [remembered] last known clock times (e.g. from localStorage)
 * @returns {{riseMin:number,setMin:number,source:'today'|'last'|'remembered'|'default'}}
 */
export function sunClock(daily, nowMs, remembered = null) {
  const valid = (Array.isArray(daily) ? daily : []).filter(
    (d) => d && Number.isFinite(d.sunrise) && Number.isFinite(d.sunset),
  );
  if (valid.length) {
    const today = dateKey(nowMs);
    const hit = valid.find((d) => d.date === today);
    // No entry for today: use the newest day we have.
    const newest = valid.reduce((a, b) => (b.date > a.date ? b : a));
    const pick = hit || newest;
    return {
      riseMin: minutesOfDay(pick.sunrise),
      setMin: minutesOfDay(pick.sunset),
      source: hit ? 'today' : 'last',
    };
  }
  if (remembered && Number.isFinite(remembered.riseMin) && Number.isFinite(remembered.setMin)) {
    return { riseMin: remembered.riseMin, setMin: remembered.setMin, source: 'remembered' };
  }
  return { riseMin: DEFAULT_RISE_MIN, setMin: DEFAULT_SET_MIN, source: 'default' };
}

/**
 * @param {number} nowMs
 * @param {{riseMin:number,setMin:number}} sun
 * @returns {'eink'|'slate'}
 */
export function themeAt(nowMs, sun) {
  const m = minutesOfDay(nowMs);
  return m >= sun.riseMin && m < sun.setMin ? 'eink' : 'slate';
}

/** Only "eink" and "slate" are valid manual overrides. */
export function parseOverride(search) {
  const m = /[?&]theme=(eink|slate)(?:&|$)/.exec(search || '');
  return m ? /** @type {'eink'|'slate'} */ (m[1]) : null;
}

/** The saved choice from the on-screen menu. Anything unknown means automatic. */
export function parseMode(v) {
  return v === 'eink' || v === 'slate' ? v : 'auto';
}

/** Which theme to show: a ?theme= link first, then the menu choice, then the sun. */
export function pickTheme(override, mode, nowMs, sun) {
  if (override) return override;
  const m = parseMode(mode);
  return m === 'auto' ? themeAt(nowMs, sun) : m;
}

export const THEME_COLORS = { eink: '#E9E7DF', slate: '#1d2023' };
