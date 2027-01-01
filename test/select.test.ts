import { describe, expect, it } from 'vitest';
import { billsView, countdownView, keepCalendar, calendarsDown, downNote, KIND_NAMES, kindNames, endOf, rangeLabel, todayView, untilLabel, weekView } from '../public/js/select.js';
import { ageText, billsFit, shoppingFit, splitQty } from '../public/js/fmt.js';
import { localToMs } from '../public/js/tz.js';

// Tuesday 15 Dec 2026, 11:15.
const NOW = localToMs(2026, 12, 15, 11, 15);
const T = (d: number, h: number, mi = 0) => localToMs(2026, 12, d, h, mi);
type Kind = 'kad' | 'fam' | 'per';
let n = 0;
const ev = (title: string, start: number, end: number, over: Partial<{ allDay: boolean; kind: Kind; big: boolean; birthday: boolean; detail: string; location: string }> = {}) => ({
  title: title + (n++ ? '' : ''), detail: '', location: '', start, end, allDay: false, kind: 'kad' as Kind, big: false, birthday: false, ...over,
});
const day = (d: number, title: string, over = {}) => ev(title, T(d, 0), T(d + 1, 0), { allDay: true, ...over });

describe('Today', () => {
  it('hero is what is on now, with up to 2 more rows (all-day included), then 3 for tomorrow', () => {
    const events = [
      ev('Site walkthrough', T(15, 10), T(15, 13, 30)),
      ev('Parking papers', T(15, 14), T(15, 15)),
      day(15, 'No pick ups'),
      ev('Late call', T(15, 17), T(15, 18)),
      day(16, 'Sam birthday', { kind: 'per' }),
      ev('Supplier replies', T(16, 9, 30), T(16, 10)),
      ev('Consulting', T(16, 14), T(16, 15)),
      ev('Another', T(16, 16), T(16, 17)),
    ];
    const v = todayView(events, NOW);
    expect(v.hero.mode).toBe('now');
    expect(v.hero.event.title).toBe('Site walkthrough');
    expect(v.rows.map((e: any) => e.title)).toEqual(['Parking papers', 'Late call']);
    expect(v.tomorrow.map((e: any) => e.title)).toEqual(['Sam birthday', 'Supplier replies', 'Consulting']);
  });
  it('shows an all-day row when there is room', () => {
    const v = todayView([ev('On now', T(15, 11), T(15, 12)), day(15, 'All day thing')], NOW);
    expect(v.rows.map((e: any) => e.title)).toEqual(['All day thing']);
  });
  it('past events are not shown', () => {
    const v = todayView([ev('Early', T(15, 8), T(15, 9)), ev('Later', T(15, 15), T(15, 16))], NOW);
    expect(v.hero).toMatchObject({ mode: 'next' });
    expect(v.hero.event.title).toBe('Later');
    expect(v.rows).toEqual([]);
  });
  it('nothing else on today', () => {
    const v = todayView([ev('Early', T(15, 8), T(15, 9))], NOW);
    expect(v.hero.mode).toBe('none');
    expect(v.rows).toEqual([]);
    expect(todayView([], NOW).hero.mode).toBe('none');
  });
  it('several overlapping now: the latest started is the hero, the others are rows', () => {
    const v = todayView([ev('A', T(15, 9), T(15, 12)), ev('B', T(15, 11), T(15, 12)), ev('C', T(15, 10), T(15, 12, 30)), ev('D', T(15, 14), T(15, 15))], NOW);
    expect(v.hero.event.title).toBe('B');
    expect(v.rows.map((e: any) => e.title)).toEqual(['A', 'C']);
  });
  it('multi-day all-day events show on every day they cover', () => {
    const trip = ev('Trip', T(14, 0), T(17, 0), { allDay: true });
    expect(todayView([trip], NOW).rows.map((e: any) => e.title)).toEqual(['Trip']);
    expect(todayView([trip], NOW).tomorrow).toHaveLength(1);
    expect(todayView([trip], T(17, 9)).rows).toEqual([]);
  });
  it('an event that ended exactly now is gone', () => {
    expect(todayView([ev('Ends', T(15, 10), T(15, 11, 15))], NOW).hero.mode).toBe('none');
  });
  it('zero-length events count as short blocks', () => {
    const z = ev('Ping', T(15, 11, 10), T(15, 11, 10));
    expect(endOf(z)).toBeGreaterThan(z.start);
    expect(todayView([z], NOW).hero.mode).toBe('now');
    expect(untilLabel(z, NOW)).toBe('');
  });
  it('uses Sydney days even when the viewer clock is elsewhere (late evening is still today)', () => {
    const late = localToMs(2026, 12, 15, 23, 30);
    const v = todayView([ev('Midnight snack', T(15, 23, 45), T(16, 0, 15))], late);
    expect(v.hero.mode).toBe('next');
    expect(untilLabel(v.hero.event, T(15, 23, 50))).toMatch(/^until Wed /);
  });
});

describe('Week', () => {
  const big = (t: string, s: number, e: number, o = {}) => ev(t, s, e, { big: true, ...o });
  it('hero is tomorrow\'s main big event (birthday first), then next 3, no repeats', () => {
    const events = [
      big('Consulting', T(16, 14), T(16, 15), { kind: 'per', location: '33 Example St' }),
      day(16, 'Sam birthday', { kind: 'per', big: true, birthday: true }),
      big('AGM', T(17, 14), T(17, 15)),
      big('Coffee', T(18, 10, 30), T(18, 11, 30)),
      big('Dinner', T(19, 19), T(19, 21), { kind: 'fam' }),
      big('Far future', T(22, 9), T(22, 10)),
      ev('Small block', T(16, 9), T(16, 10)),
    ];
    const v = weekView(events, NOW);
    expect(v.hero!.title).toBe('Sam birthday');
    expect(v.tiles.map((e: any) => e.title)).toEqual(['Consulting', 'AGM', 'Coffee']);
    expect(v.tiles).not.toContain(v.hero);
  });
  it('when nothing big is tomorrow the hero is the next big one', () => {
    const v = weekView([big('Later', T(18, 9), T(18, 10)), big('Later 2', T(19, 9), T(19, 10)), big('Earlier today', T(15, 8), T(15, 9)), big('Today pm', T(15, 15), T(15, 16))], NOW);
    expect(v.hero!.title).toBe('Later');
    expect(v.tiles.map((e: any) => e.title)).toEqual(['Later 2']);
  });
  it('never uses today (those belong to the Today page), even an event still running', () => {
    const v = weekView([big('Today pm', T(15, 15), T(15, 16)), big('Runs into tomorrow', T(15, 22), T(16, 1)), big('Thu', T(17, 9), T(17, 10))], NOW);
    expect(v.hero!.title).toBe('Runs into tomorrow');
    expect(v.tiles.map((e: any) => e.title)).toEqual(['Thu']);
    expect(weekView([big('Today pm', T(15, 15), T(15, 16))], NOW).hero).toBeNull();
  });
  it('empty states', () => {
    const none = weekView([], NOW);
    expect(none.hero).toBeNull();
    expect(none.tiles).toEqual([]);
    expect(weekView([ev('small', T(16, 9), T(16, 10))], NOW).hero).toBeNull();
  });
  it('strip: Monday to Sunday, today, past, markers by category', () => {
    const v = weekView([big('A', T(16, 9), T(16, 10), { kind: 'per' }), big('B', T(16, 11), T(16, 12), { kind: 'kad' }), big('C', T(18, 9), T(18, 10), { kind: 'fam' })], NOW);
    expect(v.days.map((d: any) => d.num)).toEqual([14, 15, 16, 17, 18, 19, 20]);
    expect(v.days.map((d: any) => d.letter).join('')).toBe('MTWTFSS');
    expect(v.days[0]!.past).toBe(true);
    expect(v.days[1]!.today).toBe(true);
    expect(v.days[2]!.past).toBe(false);
    expect(v.days[2]!.kinds).toEqual(['kad', 'per']);
    expect(v.days[4]!.kinds).toEqual(['fam']);
    expect(v.range).toBe('Dec 14–20');
  });
  it('range label across months', () => {
    expect(rangeLabel('2026-12-28')).toBe('Dec 28–Jan 3');
  });
});

describe('shopping and text helpers', () => {
  it('fits 10 landscape, 8 portrait, and counts the rest', () => {
    expect(shoppingFit(4, 'land')).toEqual({ shown: 4, more: 0 });
    expect(shoppingFit(10, 'land')).toEqual({ shown: 10, more: 0 });
    expect(shoppingFit(14, 'land')).toEqual({ shown: 10, more: 4 });
    expect(shoppingFit(10, 'port')).toEqual({ shown: 8, more: 2 });
    expect(shoppingFit(8, 'port')).toEqual({ shown: 8, more: 0 });
    expect(shoppingFit(9, 'port')).toEqual({ shown: 8, more: 1 });
    expect(shoppingFit(0, 'port')).toEqual({ shown: 0, more: 0 });
  });
  it('shows up to 4 bills, else 3 and a count', () => {
    expect(billsFit(0)).toEqual({ shown: 0, more: 0 });
    expect(billsFit(4)).toEqual({ shown: 4, more: 0 });
    expect(billsFit(5)).toEqual({ shown: 3, more: 2 });
    expect(billsFit(40)).toEqual({ shown: 3, more: 37 });
  });
  it('splits quantities', () => {
    expect(splitQty('Avocados x3')).toEqual({ name: 'Avocados', qty: '×3' });
    expect(splitQty('Avocados × 3')).toEqual({ name: 'Avocados', qty: '×3' });
    expect(splitQty('Max')).toEqual({ name: 'Max', qty: '' });
  });
  it('age text', () => {
    expect(ageText(5 * 60000)).toBe('5 min');
    expect(ageText(2 * 3600000 + 1000)).toBe('2h');
    expect(ageText(72 * 3600000)).toBe('3d');
  });
});

describe('calendar names and unavailable note', () => {
  it('names come from each calendar, with neutral fallbacks', () => {
    expect(kindNames(undefined)).toEqual({ kad: 'Work', fam: 'Family', per: 'Personal' });
    expect(kindNames([{ kind: 'kad', name: 'Studio' }, { kind: 'per', name: '' }]).kad).toBe('Studio');
    expect(kindNames([{ kind: 'kad', name: 'Studio' }, { kind: 'per', name: '' }]).per).toBe('Personal');
    expect(KIND_NAMES.kad).toBe('Work');
    expect(kindNames([{ kind: 'kad', name: 'Work A' }, { kind: 'kad', name: 'Work B' }, { kind: 'fam', name: 'Home' }])).toEqual({ kad: 'Work', fam: 'Home', per: 'Personal' });
  });
  it('counts calendars that could not load', () => {
    const mk = (...st: string[]) => ({ calendars: st.map((status) => ({ status })) });
    expect(downNote(mk('ok', 'ok'))).toBe('');
    expect(downNote(mk('ok', 'error'))).toBe('1 calendar unavailable');
    expect(downNote(mk('stale', 'error', 'ok'))).toBe('2 calendars unavailable');
    expect(calendarsDown(undefined)).toBe(0);
  });
});

describe('keepCalendar', () => {
  const old = { status: 'ok', events: [{ title: 'Alpha' }], calendars: [{ kind: 'per', name: 'Me', status: 'ok' }] };
  it('keeps the old events through a short server error, and says so', () => {
    const k = keepCalendar(old, { status: 'error', updatedAt: null });
    expect(k.events).toHaveLength(1);
    expect(downNote(k)).toBe('1 calendar unavailable');
  });
  it('passes every other reply through, even an empty one', () => {
    for (const next of [{ status: 'ok', events: [] }, { status: 'not_connected' }, { status: 'loading' }]) expect(keepCalendar(old, next)).toBe(next);
    const err = { status: 'error', updatedAt: null };
    expect(keepCalendar(null, err)).toBe(err);
  });
});

describe('Bills', () => {
  const bill = (d: number, name: string, amount: string, over = {}) => day(d, name + ' ' + amount, { bill: { name, amount }, ...over });
  it('hides bills from Today and Week', () => {
    const events = [bill(16, 'Insurance', '$86', { big: true, kind: 'fam' }), bill(15, 'Gym', '$43'), ev('Sprint', T(16, 9), T(16, 10), { big: true })];
    const t = todayView(events, NOW);
    expect(t.rows).toEqual([]);
    expect(t.tomorrow.map((e: any) => e.title)).toEqual(['Sprint']);
    expect(t.hero.mode).toBe('none');
    const w = weekView(events, NOW);
    expect(w.hero.title).toBe('Sprint');
    expect(w.tiles).toEqual([]);
    expect(w.days.every((d: any) => !d.kinds.includes('fam'))).toBe(true);
  });
  it('lists bills from today to 7 days ahead, soonest first', () => {
    const events = [bill(22, 'Rent', '$1,800'), bill(23, 'Late', '$5'), bill(16, 'Insurance', '$86'), bill(15, 'Gym', '$43'), ev('Timed', T(16, 9), T(16, 10))];
    expect(billsView(events, NOW).map((b) => [b.day, b.name, b.amount])).toEqual([
      ['Today', 'Gym', '$43'],
      ['Wed', 'Insurance', '$86'],
      ['Tue', 'Rent', '$1,800'],
    ]);
  });
  it('a past bill is gone, a bill that is still on counts as today, and no bills gives an empty list', () => {
    expect(billsView([bill(14, 'Old', '$1')], NOW)).toEqual([]);
    expect(billsView([day(14, 'Long', { bill: { name: 'Long', amount: '$9' }, end: T(17, 0) })], NOW)[0]).toMatchObject({ day: 'Today' });
    expect(billsView([], NOW)).toEqual([]);
  });
});

describe('Countdown view', () => {
  const c = (title: string, startDay: number, over: Partial<{ end: number; allDay: boolean }> = {}) => ({ title, kind: 'fam' as Kind, start: T(startDay, 0), end: T(startDay + 1, 0), allDay: true, ...over });
  it('counts home calendar days, soonest first, 0 for today', () => {
    const v = countdownView([c('Later', 25), c('Today thing', 15), c('Tomorrow', 16)], NOW);
    expect(v.map((x) => [x.title, x.days])).toEqual([['Today thing', 0], ['Tomorrow', 1], ['Later', 10]]);
    expect(v[2]).toMatchObject({ long: 'Friday 25 Dec', short: 'Fri 25 Dec' });
  });
  it('a multi-day event that is on now counts as today; 366 days is the limit', () => {
    expect(countdownView([c('Trip', 13, { end: T(18, 0) })], NOW)[0]).toMatchObject({ days: 0, long: 'Tuesday 15 Dec' });
    expect(countdownView([c('Far', 15 + 366)], NOW)[0].days).toBe(366);
    expect(countdownView([c('Too far', 15 + 367)], NOW)).toEqual([]);
  });
  it('drops events that are over and copes with nothing', () => {
    expect(countdownView([c('Over', 14)], NOW)).toEqual([]);
    expect(countdownView(undefined, NOW)).toEqual([]);
  });
});
