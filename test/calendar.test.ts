import { describe, expect, it } from 'vitest';
import { parseConfig, windowFor } from '../src/calendar/index.js';
import { CalendarCore } from '../src/calendar/store.js';
import { FakeStorage } from './helpers/do.js';
import { mergeEvents, similarTitles } from '../src/calendar/merge.js';
import { errorCode, fetchFeed, FeedError } from '../src/calendar/feed.js';
import { parseFeed } from '../src/calendar/parse.js';
import { prefilterIcs } from '../src/calendar/prefilter.js';
import { localToMs, setTimeZone } from '../public/js/tz.js';
import { feed, OUTLOOK_VTZ, SYDNEY_VTZ, vevent } from './helpers/ics.js';

// Tuesday 15 Dec 2026, 11:15 in Sydney (daylight saving).
const NOW = localToMs(2026, 12, 15, 11, 15);
const W = windowFor(NOW);
const opts = (over = {}) => ({ me: ['me@example.com'], kind: 'kad' as const, cal: 0, winStart: W.winStart, winEnd: W.winEnd, ...over });
const run = (ics: string, over = {}) => parseFeed(ics, opts(over)).events;
const SYD = ';TZID=Australia/Sydney:';

describe('window', () => {
  it('is Monday of this week to 8 days ahead, in Sydney days', () => {
    expect(W.startKey).toBe('2026-12-14');
    expect(W.endKey).toBe('2026-12-23');
    expect(W.winStart).toBe(localToMs(2026, 12, 14));
    expect(W.winEnd).toBe(localToMs(2026, 12, 24));
  });
});

describe('times and zones', () => {
  it('reads an IANA zone', () => {
    const [e] = run(feed([vevent({ summary: 'Alpha', start: SYD + '20261216T140000', end: SYD + '20261216T150000' })]));
    expect(e!.start).toBe(localToMs(2026, 12, 16, 14, 0));
    expect(e!.end).toBe(localToMs(2026, 12, 16, 15, 0));
    expect(e!.allDay).toBe(false);
  });
  it('reads UTC (Z) times', () => {
    const [e] = run(feed([vevent({ start: ':20261216T030000Z', end: ':20261216T040000Z' })]));
    expect(e!.start).toBe(Date.UTC(2026, 11, 16, 3, 0));
  });
  it('reads Outlook Windows zone names, with and without VTIMEZONE', () => {
    const ev = vevent({ start: ';TZID=AUS Eastern Standard Time:20261216T140000', end: ';TZID=AUS Eastern Standard Time:20261216T150000' });
    const a = run(feed([ev], [OUTLOOK_VTZ]));
    const b = run(feed([ev]));
    expect(a[0]!.start).toBe(localToMs(2026, 12, 16, 14, 0));
    expect(b[0]!.start).toBe(localToMs(2026, 12, 16, 14, 0));
  });
  it('converts other zones', () => {
    const [e] = run(feed([vevent({ start: ';TZID=America/New_York:20261216T090000', end: ';TZID=America/New_York:20261216T100000' })]));
    expect(e!.start).toBe(Date.UTC(2026, 11, 16, 14, 0));
  });
  it('uses the feed VTIMEZONE for a zone name we do not know', () => {
    const vtz = SYDNEY_VTZ.replace('TZID:Australia/Sydney', 'TZID:Customized Time Zone');
    const [e] = run(feed([vevent({ start: ';TZID=Customized Time Zone:20261216T140000', end: ';TZID=Customized Time Zone:20261216T150000' })], [vtz]));
    expect(e!.start).toBe(localToMs(2026, 12, 16, 14, 0));
  });
  it('all-day and multi-day events use Sydney midnights; DTEND is exclusive', () => {
    const evs = run(
      feed([
        vevent({ summary: 'One day', start: ';VALUE=DATE:20261216', end: ';VALUE=DATE:20261217' }),
        vevent({ summary: 'Three days', start: ';VALUE=DATE:20261217', end: ';VALUE=DATE:20261220' }),
        vevent({ summary: 'No end', start: ';VALUE=DATE:20261218' }),
      ]),
    );
    const by = Object.fromEntries(evs.map((e) => [e.title, e]));
    expect(by['One day']!.allDay).toBe(true);
    expect(by['One day']!.start).toBe(localToMs(2026, 12, 16));
    expect(by['One day']!.end).toBe(localToMs(2026, 12, 17));
    expect(by['Three days']!.end).toBe(localToMs(2026, 12, 20));
    expect(by['No end']!.end).toBe(localToMs(2026, 12, 19));
  });
  it('a timed event that crosses midnight stays one event', () => {
    const [e] = run(feed([vevent({ start: SYD + '20261216T220000', end: SYD + '20261217T020000' })]));
    expect(e!.end - e!.start).toBe(4 * 3600000);
  });
});

describe('recurrence', () => {
  it('weekly events keep their wall-clock time across daylight saving ending', () => {
    const now = localToMs(2027, 4, 1, 10, 0); // DST ends Sunday 4 April 2027
    const w = windowFor(now);
    const ics = feed([vevent({ uid: 'w1', summary: 'Standup', start: SYD + '20260105T090000', end: SYD + '20260105T093000', extra: ['RRULE:FREQ=WEEKLY;BYDAY=MO'] })]);
    const evs = parseFeed(ics, { ...opts(), winStart: w.winStart, winEnd: w.winEnd }).events.sort((a, b) => a.start - b.start);
    expect(evs.map((e) => e.start)).toEqual([localToMs(2027, 3, 29, 9, 0), localToMs(2027, 4, 5, 9, 0)]);
    // 9:00 daylight (UTC+11) is 22:00Z; 9:00 standard (UTC+10) is 23:00Z.
    expect(new Date(evs[0]!.start).toISOString()).toBe('2027-03-28T22:00:00.000Z');
    expect(new Date(evs[1]!.start).toISOString()).toBe('2027-04-04T23:00:00.000Z');
  });
  it('daily events keep their wall-clock time when daylight saving starts', () => {
    const now = localToMs(2026, 10, 3, 10, 0); // starts Sunday 4 October 2026
    const w = windowFor(now);
    const ics = feed([vevent({ uid: 'd1', start: SYD + '20250101T080000', end: SYD + '20250101T083000', extra: ['RRULE:FREQ=DAILY'] })]);
    const evs = parseFeed(ics, { ...opts(), winStart: w.winStart, winEnd: w.winEnd }).events;
    const oct3 = evs.find((e) => e.start === localToMs(2026, 10, 3, 8, 0));
    const oct5 = evs.find((e) => e.start === localToMs(2026, 10, 5, 8, 0));
    expect(oct3 && oct5).toBeTruthy();
    expect(oct5!.start - oct3!.start).toBe(47 * 3600000);
  });
  it('honours UNTIL given in UTC', () => {
    // Tue/Wed 09:00 Sydney; last allowed instance is Wed 16 Dec 09:00 = 15 Dec 22:00Z.
    const ics = feed([vevent({ uid: 'u1', start: SYD + '20261201T090000', end: SYD + '20261201T100000', extra: ['RRULE:FREQ=DAILY;UNTIL=20261215T220000Z'] })]);
    const days = run(ics).map((e) => e.start);
    expect(days).toContain(localToMs(2026, 12, 16, 9, 0));
    expect(days).not.toContain(localToMs(2026, 12, 17, 9, 0));
  });
  it('honours COUNT and INTERVAL', () => {
    const ics = feed([vevent({ uid: 'c1', start: SYD + '20261214T090000', end: SYD + '20261214T100000', extra: ['RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3'] })]);
    const days = run(ics).map((e) => e.start).sort((a, b) => a - b);
    expect(days).toEqual([localToMs(2026, 12, 14, 9), localToMs(2026, 12, 16, 9), localToMs(2026, 12, 18, 9)]);
  });
  it('skips EXDATE', () => {
    const ics = feed([vevent({ uid: 'x1', start: SYD + '20261214T090000', end: SYD + '20261214T100000', extra: ['RRULE:FREQ=DAILY;COUNT=4', 'EXDATE;TZID=Australia/Sydney:20261215T090000'] })]);
    const days = run(ics).map((e) => e.start);
    expect(days).not.toContain(localToMs(2026, 12, 15, 9));
    expect(days).toHaveLength(3);
  });
  it('applies RECURRENCE-ID overrides: moved and cancelled', () => {
    const master = vevent({ uid: 'o1', summary: 'Series', start: SYD + '20261214T090000', end: SYD + '20261214T100000', extra: ['RRULE:FREQ=DAILY;COUNT=5'] });
    const moved = vevent({ uid: 'o1', summary: 'Series moved', start: SYD + '20261215T160000', end: SYD + '20261215T170000', extra: ['RECURRENCE-ID;TZID=Australia/Sydney:20261215T090000'] });
    const gone = vevent({ uid: 'o1', summary: 'Series', start: SYD + '20261216T090000', end: SYD + '20261216T100000', extra: ['RECURRENCE-ID;TZID=Australia/Sydney:20261216T090000', 'STATUS:CANCELLED'] });
    const evs = run(feed([master, moved, gone]));
    const starts = evs.map((e) => e.start);
    expect(starts).toContain(localToMs(2026, 12, 15, 16));
    expect(starts).not.toContain(localToMs(2026, 12, 15, 9));
    expect(starts).not.toContain(localToMs(2026, 12, 16, 9));
    expect(starts).toContain(localToMs(2026, 12, 14, 9));
    expect(starts).toContain(localToMs(2026, 12, 17, 9));
    expect(evs.find((e) => e.start === localToMs(2026, 12, 15, 16))!.title).toBe('Series moved');
  });
  it('a long-running old daily series is cheap and still right', () => {
    const ics = feed([vevent({ uid: 'old', start: SYD + '20150101T080000', end: SYD + '20150101T081500', extra: ['RRULE:FREQ=DAILY'] })]);
    const evs = run(ics);
    expect(evs).toHaveLength(10);
  });
});

describe('skip rules', () => {
  it('skips CANCELLED and events I declined', () => {
    const evs = run(
      feed([
        vevent({ summary: 'Cancelled', start: SYD + '20261216T090000', end: SYD + '20261216T100000', extra: ['STATUS:CANCELLED'] }),
        vevent({ summary: 'Declined', start: SYD + '20261216T110000', end: SYD + '20261216T120000', extra: ['ATTENDEE;PARTSTAT=DECLINED:mailto:ME@example.com', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:pat@example.com'] }),
        vevent({ summary: 'Someone else declined', start: SYD + '20261216T130000', end: SYD + '20261216T140000', extra: ['ATTENDEE;PARTSTAT=DECLINED:mailto:pat@example.com', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:me@example.com'] }),
        vevent({ summary: 'Kept', start: SYD + '20261216T150000', end: SYD + '20261216T160000' }),
      ]),
    );
    expect(evs.map((e) => e.title).sort()).toEqual(['Kept', 'Someone else declined']);
  });
  it('drops events outside the window', () => {
    const evs = run(
      feed([
        vevent({ summary: 'Last week', start: SYD + '20261207T090000', end: SYD + '20261207T100000' }),
        vevent({ summary: 'Next month', start: SYD + '20270120T090000', end: SYD + '20270120T100000' }),
        vevent({ summary: 'Monday', start: SYD + '20261214T090000', end: SYD + '20261214T100000' }),
      ]),
    );
    expect(evs.map((e) => e.title)).toEqual(['Monday']);
  });
});

describe('big events', () => {
  const big = (extra: string[], start = SYD + '20261216T090000', end = SYD + '20261216T100000', kind: 'kad' | 'fam' | 'per' = 'kad', summary = 'Thing') =>
    run(feed([vevent({ summary, start, end, extra })]), { kind })[0]!.big;
  it('kad block with nobody else and no place is not big', () => {
    expect(big([])).toBe(false);
    expect(big(['ATTENDEE:mailto:me@example.com'])).toBe(false);
  });
  it('a real location makes it big, a video link does not', () => {
    expect(big(['LOCATION:12 Example St, Town'])).toBe(true);
    expect(big(['LOCATION:https://zoom.us/j/123'])).toBe(false);
    expect(big(['LOCATION:Microsoft Teams Meeting'])).toBe(false);
    expect(big(['LOCATION:Google Meet (meet.google.com/abc-defg-hij)'])).toBe(false);
  });
  it('another attendee makes it big', () => {
    expect(big(['ATTENDEE:mailto:pat@example.com'])).toBe(true);
    expect(big(['ATTENDEE;CUTYPE=RESOURCE:mailto:room@example.com'])).toBe(false);
  });
  it('birthdays are big', () => {
    expect(big([], SYD + '20261216T090000', SYD + '20261216T100000', 'kad', "Sam's Birthday")).toBe(true);
  });
  it('all-day events are big unless kad', () => {
    const ad = [';VALUE=DATE:20261216', ';VALUE=DATE:20261217'] as const;
    expect(big([], ad[0], ad[1], 'kad')).toBe(false);
    expect(big([], ad[0], ad[1], 'per')).toBe(true);
    expect(big([], ad[0], ad[1], 'fam')).toBe(true);
  });
  it('short location keeps just the first part', () => {
    expect(run(feed([vevent({ start: SYD + '20261216T090000', end: SYD + '20261216T100000', extra: ['LOCATION:Cafe Nova Town\\, 1 Foo St\\, Town NSW'] })]))[0]!.location).toBe('Cafe Nova Town');
  });
});

describe('title cleaning inside the parser', () => {
  it('cleans and splits', () => {
    const [e] = run(feed([vevent({ summary: 'RE: FW: Meeting with Pat Example to discuss the budget', start: SYD + '20261216T090000', end: SYD + '20261216T100000' })]));
    expect(e!.title).toBe('Pat Example');
    expect(e!.detail).toBe('the budget');
  });
});

describe('merging doubles', () => {
  const tag = (title: string, kind: 'kad' | 'fam' | 'per', cal: number, uid = '', over = {}) => ({
    title, detail: '', location: '', start: 1000, end: 2000, allDay: false, kind, big: false, birthday: false, uid, cal, ...over,
  });
  it('merges the same UID and time across calendars', () => {
    const out = mergeEvents([tag('Lunch', 'kad', 0, 'same'), tag('Totally different words', 'per', 1, 'same')]);
    expect(out).toHaveLength(1);
    expect(out[0]!.kind).toBe('per');
  });
  it('merges similar titles at the same time, expanding "pt"', () => {
    expect(mergeEvents([tag('PT with Sam', 'kad', 0), tag('Personal training Sam', 'per', 1)])).toHaveLength(1);
  });
  it('does not merge "Alice x Bob" with "Write job ads" at the same time', () => {
    expect(mergeEvents([tag('Alice x Bob', 'kad', 0), tag('Write job ads', 'kad', 1)])).toHaveLength(2);
  });
  it('does not merge different times, or the same calendar', () => {
    expect(mergeEvents([tag('Lunch', 'kad', 0), tag('Lunch', 'kad', 1, '', { start: 1500 })])).toHaveLength(2);
    expect(mergeEvents([tag('Lunch', 'kad', 0), tag('Lunch', 'kad', 0)])).toHaveLength(2);
  });
  it('prefers fam, then per, then kad; keeps the details of both', () => {
    const a = mergeEvents([tag('Dinner', 'kad', 0, 'u', { location: 'Cafe' }), tag('Dinner', 'fam', 1, 'u', { big: true })]);
    expect(a).toHaveLength(1);
    expect(a[0]!.kind).toBe('fam');
    expect(a[0]!.location).toBe('Cafe');
    expect(a[0]!.big).toBe(true);
    expect(mergeEvents([tag('Dinner', 'kad', 0, 'u'), tag('Dinner', 'per', 1, 'u')])[0]!.kind).toBe('per');
    expect(mergeEvents([tag('Dinner', 'per', 0, 'u'), tag('Dinner', 'fam', 1, 'u')])[0]!.kind).toBe('fam');
  });
});

describe('prefilter', () => {
  it('drops out-of-window plain events, keeps recurring and overrides', () => {
    const ics = feed(
      [
        vevent({ uid: 'a', summary: 'Old', start: SYD + '20240101T090000', end: SYD + '20240101T100000' }),
        vevent({ uid: 'b', summary: 'Soon', start: SYD + '20261216T090000', end: SYD + '20261216T100000' }),
        vevent({ uid: 'c', summary: 'Series', start: SYD + '20200101T090000', end: SYD + '20200101T100000', extra: ['RRULE:FREQ=DAILY'] }),
        vevent({ uid: 'd', summary: 'Ended series', start: SYD + '20200101T090000', end: SYD + '20200101T100000', extra: ['RRULE:FREQ=DAILY;UNTIL=20210101T000000Z'] }),
        vevent({ uid: 'e', summary: 'Future series', start: SYD + '20300101T090000', end: SYD + '20300101T100000', extra: ['RRULE:FREQ=DAILY'] }),
        vevent({ uid: 'f', summary: 'Cancelled', start: SYD + '20261216T090000', end: SYD + '20261216T100000', extra: ['STATUS:CANCELLED'] }),
      ],
      [SYDNEY_VTZ],
    );
    const { text, stats } = prefilterIcs(ics, W.startKey, W.endKey);
    expect(stats.blocks).toBe(6);
    expect(stats.kept).toBe(2);
    expect(text).toContain('Soon');
    expect(text).toContain('Series');
    expect(text).not.toContain('Old');
    expect(text).not.toContain('Ended series');
    expect(text).toContain('BEGIN:VTIMEZONE');
  });
});

describe('config', () => {
  it('accepts https and webcal only', () => {
    const c = parseConfig(JSON.stringify({ me: ['A@x.com'], calendars: [{ name: 'a', kind: 'kad', url: 'webcal://example.com/a.ics' }] }));
    expect(c.calendars[0]!.url).toBe('https://example.com/a.ics');
    expect(c.me).toEqual(['a@x.com']);
    expect(() => parseConfig(JSON.stringify({ calendars: [{ name: 'a', kind: 'kad', url: 'http://example.com/a.ics' }] }))).toThrow();
    expect(() => parseConfig('not json')).toThrow();
    expect(() => parseConfig(JSON.stringify({ calendars: [{ name: 'a', kind: 'nope', url: 'https://e.com/a.ics' }] }))).toThrow();
  });
});

describe('calendar store (Durable Object logic)', () => {
  const two = { me: ['me@example.com'], calendars: [{ name: 'Work', kind: 'kad', url: 'https://a.test/a.ics' }, { name: 'Mine', kind: 'per', url: 'https://b.test/b.ics' }] };
  const icsA = feed([vevent({ uid: 'm', summary: 'Shared lunch', start: SYD + '20261216T120000', end: SYD + '20261216T130000' })]);
  const icsB = feed([vevent({ uid: 'm', summary: 'Shared lunch', start: SYD + '20261216T120000', end: SYD + '20261216T130000' })]);
  const mk = (cfg: unknown, map: Record<string, string>, calls: string[] = []) => {
    const st = new FakeStorage();
    const f = (async (u: string) => (calls.push(u), map[u] ? new Response(map[u]) : new Response('x', { status: 500 }))) as unknown as typeof fetch;
    const core = new CalendarCore(st, cfg === undefined ? undefined : JSON.stringify(cfg), f);
    return { st, core, calls };
  };
  const both = { 'https://a.test/a.ics': icsA, 'https://b.test/b.ics': icsB };

  it('not_connected when CALENDARS is unset', async () => {
    const { core } = mk(undefined, {});
    expect(await core.read(NOW, false)).toEqual({ status: 'not_connected', updatedAt: null });
  });
  it('read never fetches or parses: it answers loading and asks for an alarm', async () => {
    const { core, st, calls } = mk(two, both);
    const s = await core.read(NOW, false);
    expect(s.status).toBe('loading');
    expect(calls).toEqual([]);
    expect(st.alarm).toBe(NOW);
  });
  it('the alarm refreshes; then read returns merged events at once', async () => {
    const { core, st, calls } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    expect(calls).toHaveLength(2);
    const s = await core.read(NOW + 1000, false);
    expect(s.status).toBe('ok');
    expect(s.events).toHaveLength(1);
    expect(s.events![0]!.kind).toBe('per');
    expect(s.calendars!.map((c) => c.name)).toEqual(['Work', 'Mine']);
    expect(st.alarm).toBeNull();
  });
  it('does not refresh when nobody asks, and not again inside 10 minutes', async () => {
    const { core, st, calls } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    await core.read(NOW + 5 * 60000, false);
    expect(st.alarm).toBeNull();
    expect(calls).toHaveLength(2);
    await core.read(NOW + 11 * 60000, false);
    expect(st.alarm).toBe(NOW + 11 * 60000);
  });
  it('a different Sydney day asks for a refresh', async () => {
    const { core, st } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    await core.read(NOW + 13 * 3600000, false);
    expect(st.alarm).not.toBeNull();
  });
  it('events worked out in another home zone are never shown, even when the next refresh fails', async () => {
    const { core, st } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    try {
      setTimeZone('America/Los_Angeles');
      const s = await core.read(NOW + 5 * 60000, false);
      expect(s.status).toBe('loading');
      expect(s.events).toBeUndefined();
      expect(st.alarm).not.toBeNull();
      const bad = new CalendarCore(st, JSON.stringify(two), (async () => new Response('x', { status: 500 })) as unknown as typeof fetch);
      await bad.refresh(NOW + 5 * 60000);
      const after = await bad.read(NOW + 6 * 60000, false);
      expect(after.status).toBe('error');
      expect(after.events ?? []).toEqual([]);
    } finally {
      setTimeZone('Australia/Sydney');
    }
  });
  it('one calendar failing keeps its last good copy (stale) and the other still updates', async () => {
    const { core, st } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    const bad = new CalendarCore(st, JSON.stringify(two), (async (u: string) => (u.includes('a.test') ? new Response(icsA) : new Response('x', { status: 500 }))) as unknown as typeof fetch);
    await bad.refresh(NOW + 11 * 60000);
    const s = await bad.read(NOW + 12 * 60000, false);
    expect(s.status).toBe('stale');
    expect(s.calendars!.map((c) => c.status)).toEqual(['ok', 'stale']);
    expect(s.events).toHaveLength(1);
    expect(s.updatedAt).toBe(NOW);
  });
  it('error when nothing ever loaded; a failing refresh never throws and does not loop', async () => {
    const { core, st } = mk(two, {});
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    const s = await core.read(NOW + 1000, false);
    expect(s.status).toBe('error');
    expect(st.alarm).toBeNull(); // no tight retry loop: the next ask after 10 minutes retries
    await core.read(NOW + 11 * 60000, false);
    expect(st.alarm).not.toBeNull();
  });
  it('a refresh that crashes is swallowed', async () => {
    const { core, st } = mk(two, both);
    st.put = async () => {
      throw new Error('disk');
    };
    await expect(core.refresh(NOW)).resolves.toBeUndefined();
  });
  it('stores under a hash, never the URL; a changed link shows no old events; removed entries are deleted', async () => {
    const { core, st } = mk(two, both);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    const dump = JSON.stringify([...st.data.entries()]);
    expect(dump).not.toContain('a.test');
    expect(dump).not.toContain('b.test');
    const keys = [...st.data.keys()].filter((k) => k.startsWith('cal:'));
    expect(keys).toHaveLength(2);
    const moved = { ...two, calendars: [{ name: 'Work', kind: 'kad', url: 'https://c.test/c.ics' }] };
    const core2 = new CalendarCore(st, JSON.stringify(moved), (async () => new Response('x', { status: 500 })) as unknown as typeof fetch);
    const s = await core2.read(NOW + 60000, false);
    expect(s.status).toBe('loading');
    expect(s.events).toBeUndefined();
    await st.fireAlarm(core2, NOW + 60000);
    const left = [...st.data.keys()].filter((k) => k.startsWith('cal:'));
    expect(left).toHaveLength(1);
    expect(keys).not.toContain(left[0]);
  });
  it('bad config is an error with no echo of the secret', async () => {
    const { core } = mk({ calendars: [{ name: 'a', kind: 'kad', url: 'http://secret-host.test/x.ics' }] }, {});
    const s = await core.read(NOW, false);
    expect(s.status).toBe('error');
    expect(JSON.stringify(s)).not.toContain('secret-host');
  });
  it('plain http calendars only work when the Worker says dev', async () => {
    const cfg = { calendars: [{ name: 'a', kind: 'kad', url: 'http://127.0.0.1:8799/a.ics' }] };
    const { core } = mk(cfg, {});
    expect((await core.read(NOW, false)).status).toBe('error');
    expect((await core.read(NOW, true)).status).toBe('loading');
  });
});

describe('merge rule', () => {
  it('keeps apart titles that only share generic words', () => {
    expect(similarTitles('Lunch with Sam', 'Lunch with Mum')).toBe(false);
    expect(similarTitles('Team meeting', 'Board meeting')).toBe(false);
    expect(similarTitles('School pickup', 'School concert')).toBe(false);
    expect(similarTitles('Catch up', 'Catch up with Sam')).toBe(false);
    expect(similarTitles('Sam', 'Sam swimming')).toBe(false);
    expect(similarTitles('School', 'School concert')).toBe(false);
  });
  it('merges same-event titles', () => {
    expect(similarTitles('Robin PT Gym', 'Personal Training')).toBe(true);
    expect(similarTitles('Parent interview', 'Parent interview Room 4')).toBe(true);
    expect(similarTitles('Lunch with Sam', 'Lunch with Sam')).toBe(true);
    expect(similarTitles('Lunch', 'lunch')).toBe(true);
  });
  it('needs the same start and end, then same UID or similar title', () => {
    const mk = (cal: number, title: string, uid: string, s = 12) => ({ ...run(feed([vevent({ uid, summary: title, start: SYD + `20261216T${s}0000`, end: SYD + '20261216T140000' })]))[0]!, cal });
    expect(mergeEvents([mk(0, 'Lunch with Sam', 'a'), mk(1, 'Lunch with Mum', 'b')])).toHaveLength(2);
    expect(mergeEvents([mk(0, 'Alpha', 'same'), mk(1, 'Beta', 'same')])).toHaveLength(1);
    expect(mergeEvents([mk(0, 'Alpha', 'same'), mk(1, 'Alpha', 'other', 13)])).toHaveLength(2);
  });
});

describe('prefilter edge cases', () => {
  const ev = (start: string, end: string, name = 'Edge', extra: string[] = []) => vevent({ summary: name, start, end, extra });
  it('reads a quoted TZID that contains a colon, in or out of the window', () => {
    const inside = ev(';TZID="(UTC+10:00) Canberra, Melbourne, Sydney":20261216T140000', ';TZID="(UTC+10:00) Canberra, Melbourne, Sydney":20261216T150000', 'Inside');
    const outside = ev(';TZID="(UTC+10:00) Canberra, Melbourne, Sydney":20250101T140000', ';TZID="(UTC+10:00) Canberra, Melbourne, Sydney":20250101T150000', 'Outside');
    const r = prefilterIcs(feed([inside, outside]), W.startKey, W.endKey);
    expect(r.stats.kept).toBe(1);
    expect(r.text).toContain('Inside');
    expect(r.text).not.toContain('Outside');
  });
  it('reads a folded DTSTART line; keeps the block when unsure', () => {
    const folded = ['BEGIN:VEVENT', 'UID:f1', 'SUMMARY:Folded', 'DTSTART;TZID=Australia/Sy', ' dney:20261216T090000', 'DTEND;TZID=Australia/Sydney:20261216T100000', 'END:VEVENT'].join('\r\n');
    const odd = ['BEGIN:VEVENT', 'UID:f2', 'SUMMARY:No start here', 'END:VEVENT'].join('\r\n');
    const old = ['BEGIN:VEVENT', 'UID:f3', 'SUMMARY:Ancient', 'DTSTART;TZID=Australia/Sy', ' dney:20200101T090000', 'DTEND;TZID=Australia/Sydney:20200101T100000', 'END:VEVENT'].join('\r\n');
    const r = prefilterIcs(feed([folded, odd, old]), W.startKey, W.endKey);
    expect(r.text).toContain('Folded');
    expect(r.text).toContain('No start here');
    expect(r.text).not.toContain('Ancient');
  });
});

describe('parse robustness', () => {
  it('one bad VEVENT is skipped and counted; the rest still read', () => {
    const good = vevent({ summary: 'Fine', start: SYD + '20261216T090000', end: SYD + '20261216T100000' });
    const bad = ['BEGIN:VEVENT', 'UID:bad', 'SUMMARY:Broken', 'DTSTART;TZID=Australia/Sydney:20261216T09', 'DTEND;TZID=Australia/Sydney:20261216T100000', 'END:VEVENT'].join('\r\n');
    const r = parseFeed(feed([bad, good]), opts());
    expect(r.events.map((e) => e.title)).toEqual(['Fine']);
    expect(r.skipped).toBeGreaterThanOrEqual(1);
  });
  it('long COUNT series (DAILY, COUNT=10000, from 2015) still shows up in the window', () => {
    const ics = feed([vevent({ summary: 'Daily thing', start: SYD + '20150101T080000', end: SYD + '20150101T083000', extra: ['RRULE:FREQ=DAILY;COUNT=10000'] })], [SYDNEY_VTZ]);
    const r = run(ics);
    expect(r.length).toBeGreaterThanOrEqual(8);
    expect(r.every((e) => e.title === 'Daily thing')).toBe(true);
  });
  it('a COUNT series that ended before the window gives nothing', () => {
    const ics = feed([vevent({ summary: 'Over', start: SYD + '20150101T080000', end: SYD + '20150101T083000', extra: ['RRULE:FREQ=DAILY;COUNT=100'] })], [SYDNEY_VTZ]);
    expect(run(ics)).toHaveLength(0);
  });
  it('the repeated 2:30 when clocks go back uses the FIRST one (RFC 5545)', () => {
    // Sydney clocks go back on Sunday 5 April 2026 at 3:00 AEDT to 2:00 AEST. 02:30 happens twice.
    const first = Date.UTC(2026, 3, 4, 15, 30); // 02:30 AEDT (+11)
    expect(localToMs(2026, 4, 5, 2, 30)).toBe(first);
    // A time that never happens (clocks go forward 5 Oct 2025 at 2:00) is read with the offset from before.
    expect(localToMs(2025, 10, 5, 2, 30)).toBe(Date.UTC(2025, 9, 4, 16, 30));
  });
  it('Outlook midnight-to-midnight timed event with the all-day flag counts as all-day', () => {
    const ics = feed([vevent({ summary: 'Conference', start: SYD + '20261217T000000', end: SYD + '20261218T000000', extra: ['X-MICROSOFT-CDO-ALLDAYEVENT:TRUE'] })], [SYDNEY_VTZ]);
    const [e] = run(ics);
    expect(e!.allDay).toBe(true);
    expect(e!.start).toBe(localToMs(2026, 12, 17));
    const plain = feed([vevent({ summary: 'Overnight', start: SYD + '20261217T000000', end: SYD + '20261218T000000' })], [SYDNEY_VTZ]);
    expect(run(plain)[0]!.allDay).toBe(false);
  });
});

describe('feed fetching', () => {
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
  it('follows at most 3 redirects, by hand, https only', async () => {
    const hops: string[] = [];
    const f = (async (u: string, init: RequestInit) => {
      hops.push(u);
      expect(init.redirect).toBe('manual');
      if (hops.length <= 3) return redirect(`https://h${hops.length}.test/x.ics`);
      return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR');
    }) as unknown as typeof fetch;
    await expect(fetchFeed('https://a.test/a.ics', f)).resolves.toContain('VCALENDAR');
    expect(hops).toHaveLength(4);
    const loop = (async () => redirect('https://again.test/x.ics')) as unknown as typeof fetch;
    await expect(fetchFeed('https://a.test/a.ics', loop)).rejects.toMatchObject({ code: 'redirect' });
    const down = (async () => redirect('http://plain.test/x.ics')) as unknown as typeof fetch;
    await expect(fetchFeed('https://a.test/a.ics', down)).rejects.toMatchObject({ code: 'redirect' });
  });
  it('errors carry a fixed category only, never the URL or text', async () => {
    const f = (async () => {
      throw new TypeError('fetch failed for https://secret.test/private.ics?key=abc');
    }) as unknown as typeof fetch;
    const e = await fetchFeed('https://secret.test/private.ics?key=abc', f).catch((x) => x);
    expect(e).toBeInstanceOf(FeedError);
    expect(e.message).toBe('network');
    expect(errorCode(new Error('whatever https://x.test'))).toBe('unexpected');
  });
  it('the store logs fixed categories, not messages', async () => {
    const logs: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void logs.push(a.join(' '));
    try {
      const st = new FakeStorage();
      const f = (async () => {
        throw new TypeError('boom https://secret.test/private.ics?key=abc');
      }) as unknown as typeof fetch;
      const core = new CalendarCore(st, JSON.stringify({ calendars: [{ name: 'a', kind: 'kad', url: 'https://secret.test/private.ics?key=abc' }] }), f);
      await core.read(NOW, false);
      await st.fireAlarm(core, NOW);
    } finally {
      console.error = orig;
    }
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toMatch(/secret|key=abc|boom/);
  });
});

describe('second review fixes', () => {
  const cfg = JSON.stringify({ me: [], calendars: [{ name: 'Work', kind: 'kad', url: 'https://a.test/a.ics' }] });
  const good = feed([vevent({ uid: 'g', summary: 'Alpha', start: SYD + '20261216T120000', end: SYD + '20261216T130000' })]);
  const setup = () => {
    const st = new FakeStorage();
    const ref = { body: good };
    const core = new CalendarCore(st, cfg, (async () => new Response(ref.body)) as unknown as typeof fetch);
    return { st, ref, core };
  };
  it.each([
    ['cut off part way', good.slice(0, Math.floor(good.length * 0.6))],
    ['cut off after one good event', good.slice(0, good.indexOf('END:VCALENDAR'))],
    ['header only', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'],
    ['nothing readable', 'BEGIN:VCALENDAR\r\nrubbish\r\nEND:VCALENDAR\r\n'],
  ])('a broken feed (%s) keeps the last good copy', async (_n, bad) => {
    const { st, ref, core } = setup();
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    ref.body = bad;
    await st.fireAlarm(core, NOW + 11 * 60000);
    const s = await core.read(NOW + 11 * 60000, false);
    expect(s.status).toBe('stale');
    expect(s.events).toHaveLength(1);
  });
  it('a complete but empty calendar is fine', async () => {
    const { st, ref, core } = setup();
    ref.body = feed([]);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    expect(await core.read(NOW, false)).toMatchObject({ status: 'ok', events: [] });
  });
  it('a failed save is reported, not hidden as loading', async () => {
    const { st, core } = setup();
    const put = st.put.bind(st);
    let failures = 1;
    st.put = async (k, v) => {
      if (k.startsWith('cal:') && failures-- > 0) throw new Error('too big');
      return put(k, v);
    };
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    expect((await core.read(NOW, false)).calendars![0]!.status).toBe('error');
  });
  it('loading becomes an error when a refresh left nothing behind', async () => {
    const { st, core } = setup();
    const put = st.put.bind(st);
    st.put = async (k, v) => {
      if (k.startsWith('cal:')) throw new Error('too big');
      return put(k, v);
    };
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    expect((await core.read(NOW + 30000, false)).status).toBe('loading');
    expect((await core.read(NOW + 3 * 60000, false)).status).toBe('error');
  });
  it('removing every calendar deletes the stored events', async () => {
    const { st, core } = setup();
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    const empty = new CalendarCore(st, '');
    expect((await empty.read(NOW, false)).status).toBe('not_connected');
    expect([...st.data.keys()].filter((k) => k.startsWith('cal:'))).toEqual([]);
  });
  it('a date-only UNTIL includes that whole day', () => {
    const days = run(feed([vevent({ start: SYD + '20261214T090000', end: SYD + '20261214T100000', extra: ['RRULE:FREQ=DAILY;UNTIL=20261218'] })]));
    expect(days).toHaveLength(5);
  });
});

describe('bills in the parser', () => {
  it('an all-day event with an amount is a bill; a timed one is not', () => {
    const evs = run(
      feed([
        vevent({ summary: 'Gym - $43', start: ';VALUE=DATE:20261217', end: ';VALUE=DATE:20261218' }),
        vevent({ summary: 'Dinner $60 each', start: SYD + '20261217T180000', end: SYD + '20261217T200000' }),
        vevent({ summary: 'Plain day', start: ';VALUE=DATE:20261217', end: ';VALUE=DATE:20261218' }),
      ]),
    );
    expect(evs.find((e) => e.title === 'Gym - $43')!.bill).toEqual({ name: 'Gym', amount: '$43' });
    expect(evs.find((e) => e.title.startsWith('Dinner'))!.bill).toBeUndefined();
    expect(evs.find((e) => e.title === 'Plain day')!.bill).toBeUndefined();
  });
});

describe('countdown pass', () => {
  const cfg = JSON.stringify({ me: ['me@example.com'], calendars: [{ name: 'Home', kind: 'family', url: 'https://a.test/a.ics' }] });
  const day = (n: number): string => {
    const d = new Date(Date.UTC(2026, 11, 15 + n));
    return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  };
  const allDay = (uid: string, summary: string, n: number, extra: string[] = []) => vevent({ uid, summary, start: ';VALUE=DATE:' + day(n), end: ';VALUE=DATE:' + day(n + 1), extra });
  const go = async (body: string) => {
    const st = new FakeStorage();
    const core = new CalendarCore(st, cfg, (async () => new Response(body)) as unknown as typeof fetch);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    return { st, s: await core.read(NOW, false) };
  };

  it('finds marked events far ahead, strips the marker, and sends only the needed fields', async () => {
    const { s } = await go(feed([allDay('a', '⏳ Beach holiday', 100), allDay('b', 'Beach trip planning ⌛️', 30), allDay('c', 'Unmarked far thing', 50), allDay('d', 'Near ⏳ thing', 2)]));
    expect(s.countdown!.map((c) => c.title)).toEqual(['Near thing', 'Beach trip planning', 'Beach holiday']);
    expect(Object.keys(s.countdown![0]!).sort()).toEqual(['allDay', 'end', 'kind', 'start', 'title']);
    // a marked event in range still shows normally, without the marker
    expect(s.events!.map((e) => e.title)).toEqual(['Near thing']);
  });
  it('looks 366 days ahead and no further', async () => {
    const { s } = await go(feed([allDay('a', '⏳ In range', 366), allDay('b', '⏳ Too far', 367)]));
    expect(s.countdown!.map((c) => c.title)).toEqual(['In range']);
  });
  it('keeps only the first coming day of a repeating event, and follows a moved one', async () => {
    const rep = vevent({ uid: 'r', summary: '⏳ Weekly thing', start: ';VALUE=DATE:' + day(20), end: ';VALUE=DATE:' + day(21), extra: ['RRULE:FREQ=WEEKLY;COUNT=20'] });
    const a = await go(feed([rep]));
    expect(a.s.countdown).toHaveLength(1);
    expect(a.s.countdown![0]!.start).toBe(localToMs(2027, 1, 4));
    const moved = vevent({ uid: 'r', summary: '⏳ Weekly thing', start: ';VALUE=DATE:' + day(22), end: ';VALUE=DATE:' + day(23), extra: ['RECURRENCE-ID;VALUE=DATE:' + day(20)] });
    const b = await go(feed([rep, moved]));
    expect(b.s.countdown).toHaveLength(1);
    expect(b.s.countdown![0]!.start).toBe(localToMs(2027, 1, 6));
  });
  it('one marked day of an unmarked repeating event counts down to that day', async () => {
    const rep = vevent({ uid: 'w', summary: 'Swim', start: ';VALUE=DATE:' + day(3), end: ';VALUE=DATE:' + day(4), extra: ['RRULE:FREQ=WEEKLY;COUNT=20'] });
    const gala = vevent({ uid: 'w', summary: '⏳ Swim gala', start: ';VALUE=DATE:' + day(32), end: ';VALUE=DATE:' + day(33), extra: ['RECURRENCE-ID;VALUE=DATE:' + day(31)] });
    const { s } = await go(feed([rep, gala]));
    expect(s.countdown!.map((c) => c.title)).toEqual(['Swim gala']);
  });
  it('keeps what comes after the events (time zones) and ignores an alarm summary', async () => {
    const { markedFeed } = await import('../src/calendar/countdown.js');
    const alarm = '\r\nBEGIN:VEVENT\r\nUID:z\r\nBEGIN:VALARM\r\nSUMMARY:⏳ Alarm\r\nEND:VALARM\r\nSUMMARY:Plain\r\nEND:VEVENT';
    const tz = '\r\nBEGIN:VTIMEZONE\r\nTZID:Late\r\nEND:VTIMEZONE\r\nEND:VCALENDAR\r\n';
    const good = '\r\nBEGIN:VEVENT\r\nUID:y\r\nSUMMARY:⏳ Good\r\nEND:VEVENT';
    expect(markedFeed('BEGIN:VCALENDAR' + alarm + tz)).toBeNull();
    const out = markedFeed('BEGIN:VCALENDAR' + alarm + good + tz)!;
    expect(out).toContain('TZID:Late');
    expect(out).not.toContain('Plain');
    expect(out.match(/END:VCALENDAR/g)).toHaveLength(1);
  });
  it('skips cancelled and declined events, and keeps at most 20', async () => {
    const declined = allDay('x', '⏳ Declined one', 40, ['ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com', 'ATTENDEE:mailto:other@example.com']);
    const cancelled = allDay('y', '⏳ Cancelled one', 41, ['STATUS:CANCELLED']);
    const many = Array.from({ length: 25 }, (_, i) => allDay('m' + i, '⏳ Event ' + i, 50 + i));
    const { s } = await go(feed([declined, cancelled, ...many]));
    expect(s.countdown).toHaveLength(20);
    expect(s.countdown!.map((c) => c.title)).not.toContain('Declined one');
    expect(s.countdown![0]!.title).toBe('Event 0');
  });
  it('a multi-day event that is on now is in the list and starts before today', async () => {
    const { s } = await go(feed([vevent({ uid: 't', summary: '⏳ Trip', start: ';VALUE=DATE:' + day(-2), end: ';VALUE=DATE:' + day(3) })]));
    expect(s.countdown).toHaveLength(1);
    expect(s.countdown![0]!.start).toBeLessThan(NOW);
  });
  it('does not even start the second pass when the feed has no marker', async () => {
    const { markedFeed } = await import('../src/calendar/countdown.js');
    expect(markedFeed(feed([allDay('a', 'Plain', 5)]))).toBeNull();
    expect(markedFeed(feed([allDay('a', '⏳ Marked', 5), allDay('b', 'Plain', 6)]))).toContain('Marked');
    expect(markedFeed(feed([allDay('a', '⏳ Marked', 5), allDay('b', 'Plain', 6)]))).not.toContain('Plain');
    const { s } = await go(feed([allDay('a', 'Plain', 5)]));
    expect(s.countdown).toEqual([]);
  });
  it('merges the same event from two calendars', async () => {
    const two = JSON.stringify({ me: [], calendars: [{ name: 'A', kind: 'work', url: 'https://a.test/a.ics' }, { name: 'B', kind: 'family', url: 'https://b.test/b.ics' }] });
    const st = new FakeStorage();
    const body = feed([allDay('s', '⏳ Shared holiday', 60)]);
    const core = new CalendarCore(st, two, (async () => new Response(body)) as unknown as typeof fetch);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    const s = await core.read(NOW, false);
    expect(s.countdown).toHaveLength(1);
    expect(s.countdown![0]!.kind).toBe('fam');
  });
  it('a feed with an unreadable marked event still saves the calendar', async () => {
    const bad = 'BEGIN:VEVENT\r\nUID:z\r\nSUMMARY:⏳ Broken\r\nDTSTART:not-a-date\r\nEND:VEVENT';
    const { s } = await go(feed([allDay('a', 'Fine', 2), bad]));
    expect(s.status).toBe('ok');
    expect(s.events!.map((e) => e.title)).toContain('Fine');
  });
  it('old records without countdown still read', async () => {
    const st = new FakeStorage();
    const core = new CalendarCore(st, cfg, (async () => new Response(feed([allDay('a', 'Plain', 2)]))) as unknown as typeof fetch);
    await core.read(NOW, false);
    await st.fireAlarm(core, NOW);
    for (const [k, v] of st.data) if (k.startsWith('cal:')) delete (v as { countdown?: unknown }).countdown;
    expect((await core.read(NOW, false)).countdown).toEqual([]);
  });
});
