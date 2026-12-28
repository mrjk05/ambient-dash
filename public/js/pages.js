// THE PAGE LIST. Change the order, remove a line, or add your own page. See docs/PAGES.md.
import { renderShopping, renderToday, renderWeather, renderWeek } from './render.js';
import { countdown } from './pages/countdown.js';
import { tomorrow } from './pages/tomorrow.js';
// import { sleeps } from './pages/sleeps.js';

export const PAGES = [
  { id: 'today', draw: renderToday },
  { id: 'week', draw: renderWeek },
  countdown, // skipped by itself when no event has an hourglass in its title
  { id: 'weather', draw: renderWeather },
  tomorrow, // skipped by itself when there is no forecast
  { id: 'shopping', draw: renderShopping },
  // sleeps,
];

// Each page stays up for 20 seconds. Add  seconds: 40  to a line to change that.
