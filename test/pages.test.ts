import { describe, expect, it } from 'vitest';
import { PAGES } from '../public/js/pages.js';
import { pickShown } from '../public/js/page-kit.js';
import { sleeps, upcoming } from '../public/js/pages/sleeps.js';
import { countdown } from '../public/js/pages/countdown.js';
import { tomorrow } from '../public/js/pages/tomorrow.js';
import { localToMs } from '../public/js/tz.js';
import html from '../public/index.html?raw';

describe('page list', () => {
  it('every page has its own id and a draw function', () => {
    const all = [...PAGES, sleeps];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(p.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(typeof p.draw).toBe('function');
    }
  });
  it('the countdown page comes right after Week; the sleeps example is off by default', () => {
    const ids = PAGES.map((p) => p.id);
    expect(ids.indexOf('countdown')).toBe(ids.indexOf('week') + 1);
    expect(ids).not.toContain('sleeps');
  });
  it('the tomorrow page comes right after Weather', () => {
    const ids = PAGES.map((p) => p.id);
    expect(ids.indexOf('tomorrow')).toBe(ids.indexOf('weather') + 1);
  });
});

describe('the clock', () => {
  it('is there once, in the frame, after all pages and not inside one', () => {
    expect(html.match(/id="clock"/g)).toHaveLength(1);
    const lastPage = html.lastIndexOf('</section>');
    const clock = html.indexOf('id="clock"');
    expect(clock).toBeGreaterThan(lastPage);
    expect(clock).toBeLessThan(html.indexOf('id="menu"'));
  });
});

describe('sleeps example', () => {
  const list = [{ name: 'New Year', month: 1, day: 1 }, { name: 'Christmas', month: 12, day: 25 }];
  it('sorts by soonest and rolls into next year', () => {
    expect(upcoming(list, localToMs(2026, 12, 16, 23, 30))).toEqual([{ name: 'Christmas', days: 9 }, { name: 'New Year', days: 16 }]);
    expect(upcoming(list, localToMs(2026, 12, 25, 8))[0]).toEqual({ name: 'Christmas', days: 0 });
    expect(upcoming(list, localToMs(2026, 12, 26))[1]).toEqual({ name: 'Christmas', days: 364 });
  });
});

describe('skipping pages with show()', () => {
  const NOW = localToMs(2026, 12, 16, 11);
  const S = { data: null, lastOk: 0 };
  const page = (shown: boolean | 'throws' | undefined) => ({
    show: shown === undefined ? undefined : () => { if (shown === 'throws') throw new Error('x'); return shown; },
  });
  it('goes forward and backward past hidden pages, wrapping round', () => {
    const l = [page(undefined), page(false), page(true), page(false)];
    expect(pickShown(l, 1, 1, S, NOW)).toBe(2);
    expect(pickShown(l, 3, 1, S, NOW)).toBe(0);
    expect(pickShown(l, 1, -1, S, NOW)).toBe(0);
    expect(pickShown(l, -1, -1, S, NOW)).toBe(2);
    expect(pickShown(l, 4, 1, S, NOW)).toBe(0);
  });
  it('shows the first page when every page is hidden', () => {
    expect(pickShown([page(false), page(false)], 1, 1, S, NOW)).toBe(0);
    expect(pickShown([page(false), page(false)], 1, -1, S, NOW)).toBe(0);
  });
  it('a show() that throws counts as shown', () => {
    expect(pickShown([page(false), page('throws')], 0, 1, S, NOW)).toBe(1);
  });
  it('the countdown page is hidden without events and shown with them', () => {
    expect(countdown.show({ data: null, lastOk: 0 }, NOW)).toBe(false);
    expect(countdown.show({ data: { calendar: { countdown: [] } }, lastOk: 1 }, NOW)).toBe(false);
    const ev = { title: 'Beach holiday', start: localToMs(2026, 12, 20), end: localToMs(2026, 12, 21), allDay: true, kind: 'fam' };
    expect(countdown.show({ data: { calendar: { countdown: [ev] } }, lastOk: 1 }, NOW)).toBe(true);
  });
  it('the tomorrow page is hidden without a fresh forecast for tomorrow', () => {
    const S = (weather: unknown) => ({ data: { weather }, lastOk: 1 });
    const sec = (date: string, age = 0) => ({ status: 'ok', updatedAt: NOW - age, data: { daily: [{ date, max: 28 }], hourly: [] } });
    expect(tomorrow.show({ data: null, lastOk: 0 }, NOW)).toBe(false);
    expect(tomorrow.show(S({ status: 'error', updatedAt: null }), NOW)).toBe(false);
    expect(tomorrow.show(S(sec('2026-12-16')), NOW)).toBe(false);
    expect(tomorrow.show(S(sec('2026-12-17', 4 * 3600000)), NOW)).toBe(false);
    expect(tomorrow.show(S(sec('2026-12-17')), NOW)).toBe(true);
  });
});
