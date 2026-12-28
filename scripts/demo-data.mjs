// Made-up data for `npm run demo` and the README pictures. Nobody real lives here.
import { addDays, dateKey, keyParts, keyToMs, localToMs } from '../public/js/tz.js';

/** The same shape as the real /api/data reply. */
export function demoData(now, timeZone) {
  const today = dateKey(now);
  const at = (day, h, mi = 0) => {
    const { y, m, d } = keyParts(addDays(today, day));
    return localToMs(y, m, d, h, mi);
  };
  const ev = (kind, title, start, end, more = {}) => ({
    title, detail: '', location: '', start, end, allDay: false, kind, big: false, birthday: false, ...more,
  });
  const allDay = (kind, title, day, days = 1, more = {}) =>
    ev(kind, title, keyToMs(addDays(today, day)), keyToMs(addDays(today, day + days)), { allDay: true, ...more });

  const uv = [0, 0, 0, 0, 0, 0, 0.4, 1.2, 2.6, 4.5, 6.4, 7.8, 8.4, 8, 6.6, 4.6, 2.7, 1.2, 0.3, 0, 0, 0, 0, 0];
  return {
    generatedAt: now,
    timeZone,
    weather: {
      status: 'ok',
      updatedAt: now,
      data: {
        temp: 23.6, apparent: 24.1, dew: 11, wind: 12, code: 1, observedAt: now,
        daily: [0, 1, 2].map((n) => ({
          date: addDays(today, n), max: 26 + 2 * n, min: 17, uvMax: 8.4, sunrise: at(n, 6), sunset: at(n, 19, 30),
          atMax: { temp: 26 + 2 * n, apparent: 27 + 2 * n, dew: n ? 19 : 11, wind: 12 },
        })),
        hourly: [0, 1, 2].flatMap((n) => uv.map((v, h) => ({ t: at(n, h), uv: v }))),
      },
    },
    calendar: {
      status: 'ok',
      updatedAt: now,
      calendars: [
        { kind: 'kad', name: 'Work', status: 'ok' },
        { kind: 'fam', name: 'Family', status: 'ok' },
        { kind: 'per', name: 'Personal', status: 'ok' },
      ],
      events: [
        ev('kad', 'Design catch-up', at(0, 10), at(0, 11)),
        ev('per', 'Lunch with Priya', at(0, 12, 30), at(0, 13, 30), { location: 'Corner Cafe', big: true }),
        ev('fam', 'Swimming lessons', at(0, 16), at(0, 17), { location: 'Town pool', big: true }),
        ev('fam', 'Taco night', at(0, 18, 30), at(0, 19, 30)),
        ev('kad', 'Sprint planning', at(1, 9, 30), at(1, 10, 30), { big: true }),
        ev('fam', 'School concert', at(1, 18), at(1, 19, 30), { location: 'School hall', big: true }),
        ev('per', 'Dentist', at(2, 8, 30), at(2, 9), { location: 'Main Street', big: true }),
        ev('fam', "Grandma's birthday dinner", at(3, 17), at(3, 20), { location: "Grandma's house", big: true }),
        allDay('fam', 'Beach day', 4, 1, { location: 'North beach', big: true }),
        // Bills: all-day events with an amount. They show as one quiet line on the Week page.
        allDay('per', 'Insurance - $86', 2, 1, { bill: { name: 'Insurance', amount: '$86' } }),
        allDay('per', 'Music lessons $43', 3, 1, { bill: { name: 'Music lessons', amount: '$43' } }),
        allDay('fam', 'Rent $1,800', 5, 1, { bill: { name: 'Rent', amount: '$1,800' } }),
      ].sort((a, b) => a.start - b.start),
      // Events with an hourglass in the title (the hourglass is already taken off here).
      countdown: [
        allDay('fam', "Mia's birthday party", 10),
        allDay('fam', 'Beach holiday', 30),
        allDay('kad', 'School play', 43, 1),
      ].map(({ title, start, end, allDay: a, kind }) => ({ title, start, end, allDay: a, kind })),
    },
    shopping: {
      status: 'ok',
      updatedAt: now,
      items: ['Milk 2L', 'Sourdough', 'Bananas', 'Coffee beans', 'Taco shells', 'Limes', 'Birthday candles'],
    },
  };
}
