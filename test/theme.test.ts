import { describe, expect, it } from 'vitest';
import { parseOverride, sunClock, themeAt, parseMode, pickTheme } from '../public/js/theme.js';
import { localToMs } from '../public/js/tz.js';

// Sydney, mid December: sunrise 5:41, sunset 19:56.
const day = (y: number, m: number, d: number, rise: [number, number], set: [number, number]) => ({
  date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  sunrise: localToMs(y, m, d, rise[0], rise[1]),
  sunset: localToMs(y, m, d, set[0], set[1]),
});
const daily = [day(2026, 12, 16, [5, 41], [19, 56]), day(2026, 12, 17, [5, 42], [19, 57])];
const at = (h: number, mi: number, d = 16) => localToMs(2026, 12, d, h, mi);
const theme = (ms: number, dl = daily) => themeAt(ms, sunClock(dl, ms));

describe('theme by sun', () => {
  it('is eink between sunrise and sunset, slate otherwise', () => {
    expect(theme(at(12, 0))).toBe('eink');
    expect(theme(at(22, 0))).toBe('slate');
    expect(theme(at(3, 0))).toBe('slate');
  });
  it('flips exactly at sunrise and sunset', () => {
    expect(theme(at(5, 40))).toBe('slate');
    expect(theme(at(5, 41))).toBe('eink');
    expect(theme(at(19, 55))).toBe('eink');
    expect(theme(at(19, 56))).toBe('slate');
  });
  it('is slate after midnight until sunrise', () => {
    expect(theme(at(0, 0))).toBe('slate');
    expect(theme(at(0, 1))).toBe('slate');
    expect(theme(at(5, 0))).toBe('slate');
  });
  it('uses the day we have when the clock is on a different day (offline, old data): clock times are reused', () => {
    const old = [day(2026, 12, 10, [5, 38], [19, 52])];
    const s = sunClock(old, at(12, 0));
    expect(s.source).toBe('last');
    expect(themeAt(at(19, 51), s)).toBe('eink');
    expect(themeAt(at(19, 53), s)).toBe('slate');
    expect(themeAt(at(5, 39, 20), s)).toBe('eink');
  });
  it('with no entry for today uses the NEWEST valid day, not the first', () => {
    const old = [day(2026, 12, 1, [5, 0], [20, 30]), day(2026, 12, 10, [5, 38], [19, 52]), day(2026, 12, 5, [5, 10], [20, 10])];
    const s = sunClock(old, at(12, 0));
    expect(s.riseMin).toBe(5 * 60 + 38);
    expect(s.setMin).toBe(19 * 60 + 52);
  });
  it('with no data uses remembered times, then 6:00 and 19:30', () => {
    expect(sunClock([], at(12, 0), { riseMin: 330, setMin: 1200 })).toEqual({ riseMin: 330, setMin: 1200, source: 'remembered' });
    const none = sunClock(null, at(12, 0));
    expect(none).toEqual({ riseMin: 360, setMin: 1170, source: 'default' });
    expect(themeAt(at(5, 59), none)).toBe('slate');
    expect(themeAt(at(6, 0), none)).toBe('eink');
    expect(themeAt(at(19, 29), none)).toBe('eink');
    expect(themeAt(at(19, 30), none)).toBe('slate');
    expect(sunClock([{ date: 'x', sunrise: null, sunset: null }], at(12, 0)).source).toBe('default');
  });
  it('keeps Sydney wall-clock time across daylight saving', () => {
    // Day after DST starts (Sun 4 Oct 2026): sunrise 5:48 local, sunset 18:20 local.
    const d = [day(2026, 10, 5, [5, 48], [18, 20])];
    const s = (h: number, m: number) => themeAt(localToMs(2026, 10, 5, h, m), sunClock(d, localToMs(2026, 10, 5, h, m)));
    expect(s(5, 47)).toBe('slate');
    expect(s(5, 48)).toBe('eink');
    expect(s(18, 19)).toBe('eink');
    expect(s(18, 20)).toBe('slate');
    // DST start night itself: 1:30 exists once, 3:30 is after the skipped hour.
    expect(themeAt(localToMs(2026, 10, 4, 3, 30), sunClock(d, localToMs(2026, 10, 4, 3, 30)))).toBe('slate');
  });
  it('manual override parses only eink or slate', () => {
    expect(parseOverride('?theme=slate')).toBe('slate');
    expect(parseOverride('?a=1&theme=eink')).toBe('eink');
    expect(parseOverride('?theme=pink')).toBeNull();
    expect(parseOverride('')).toBeNull();
    expect(parseOverride('?theme=slate<script>')).toBeNull();
  });
});

describe('menu choice', () => {
  const sun = { riseMin: 6 * 60, setMin: 20 * 60 };
  const noon = Date.UTC(2026, 11, 16, 1, 0); // 12:00 in Sydney
  const night = Date.UTC(2026, 11, 16, 11, 0); // 22:00 in Sydney
  it('auto follows the sun', () => {
    expect(pickTheme(null, 'auto', noon, sun)).toBe('eink');
    expect(pickTheme(null, 'auto', night, sun)).toBe('slate');
  });
  it('a choice holds day and night', () => {
    for (const t of [noon, night]) {
      expect(pickTheme(null, 'slate', t, sun)).toBe('slate');
      expect(pickTheme(null, 'eink', t, sun)).toBe('eink');
    }
  });
  it('a theme link wins, and a bad saved value means auto', () => {
    expect(pickTheme('slate', 'eink', noon, sun)).toBe('slate');
    expect(parseMode('rubbish')).toBe('auto');
    expect(parseMode(null)).toBe('auto');
  });
});
