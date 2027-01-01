// Example page: how many sleeps until a fixed date. Copy this file to make your own.
// Off by default. Turn it on in public/js/pages.js. (The real Countdown page, for events
// with an hourglass in your calendar, is pages/countdown.js.)
import { el, fit, q } from '../page-kit.js';
import { dateKey } from '../tz.js';

// Change these. This file is public, so keep private dates out of it.
const EVENTS = [
  { name: 'Christmas', month: 12, day: 25 },
  { name: 'New Year', month: 1, day: 1 },
  { name: 'Halloween', month: 10, day: 31 },
];

const pad = (n) => String(n).padStart(2, '0');

/** Days from one 'YYYY-MM-DD' to another. */
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** The next few events, soonest first. */
export function upcoming(events, now) {
  const today = dateKey(now);
  const year = Number(today.slice(0, 4));
  return events
    .map((e) => {
      const thisYear = `${year}-${pad(e.month)}-${pad(e.day)}`;
      const date = thisYear >= today ? thisYear : `${year + 1}-${pad(e.month)}-${pad(e.day)}`;
      return { name: e.name, days: daysBetween(today, date) };
    })
    .sort((a, b) => a.days - b.days);
}

const sleepText = (n) => (n === 0 ? 'Today!' : n === 1 ? '1 sleep' : n + ' sleeps');

export const sleeps = {
  id: 'sleeps',

  // Runs once. Build the empty boxes.
  mount(root) {
    const hero = el('div', 'ds-hero page-hero');
    hero.append(el('div', 'ds-title name'), el('div', 'ds-head days'));
    root.append(hero, el('div', 'page-list'));
  },

  // Runs every minute and when new data arrives. Fill the boxes in.
  draw(root, S, now, orient) {
    const [next, ...rest] = upcoming(EVENTS, now);
    q(root, '.name').textContent = next.name;
    q(root, '.days').textContent = sleepText(next.days);
    fit(q(root, '.days'), orient === 'land' ? 160 : 260, orient === 'land' ? 140 : 150, 60);
    q(root, '.page-list').replaceChildren(
      ...rest.slice(0, 2).map((e) => {
        const row = el('div', 'ds-block page-row');
        row.append(el('b', 'ds-title', e.name), el('span', 'ds-quiet', sleepText(e.days)));
        return row;
      }),
    );
  },
};
