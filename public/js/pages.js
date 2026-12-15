// THE PAGE LIST. Change the order, remove a line, or add your own page. See docs/PAGES.md.
import { renderShopping, renderToday, renderWeather, renderWeek } from './render.js';
// import { countdown } from './pages/countdown.js';

export const PAGES = [
  { id: 'today', draw: renderToday },
  { id: 'week', draw: renderWeek },
  { id: 'weather', draw: renderWeather },
  { id: 'shopping', draw: renderShopping },
  // countdown,
];

// Each page stays up for 20 seconds. Add  seconds: 40  to a line to change that.
