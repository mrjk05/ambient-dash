import { describe, expect, it } from 'vitest';
import { PAGES } from '../public/js/pages.js';
import { countdown, upcoming } from '../public/js/pages/countdown.js';
import { localToMs } from '../public/js/tz.js';

describe('page list', () => {
  it('every page has its own id and a draw function', () => {
    const all = [...PAGES, countdown];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(p.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(typeof p.draw).toBe('function');
    }
  });
});

describe('countdown example', () => {
  const list = [{ name: 'New Year', month: 1, day: 1 }, { name: 'Christmas', month: 12, day: 25 }];
  it('sorts by soonest and rolls into next year', () => {
    expect(upcoming(list, localToMs(2026, 12, 16, 23, 30))).toEqual([{ name: 'Christmas', days: 9 }, { name: 'New Year', days: 16 }]);
    expect(upcoming(list, localToMs(2026, 12, 25, 8))[0]).toEqual({ name: 'Christmas', days: 0 });
    expect(upcoming(list, localToMs(2026, 12, 26))[1]).toEqual({ name: 'Christmas', days: 364 });
  });
});
