# Make your own page

A page is one object in one file. Work with `npm run demo` running: it uses made-up data and needs no account.

## Four steps

1. Copy `public/js/pages/countdown.js` to a new file in the same folder, like `dinner.js`.
2. Change the exported name and its `id`.
3. Add it to `public/js/pages.js`:

   ```js
   import { dinner } from './pages/dinner.js';

   export const PAGES = [
     { id: 'today', draw: renderToday },
     dinner,
     // ...
   ];
   ```

4. Reload the demo. Use `?theme=slate` and `?theme=eink` in the address to check both looks, and resize the window to check both directions.

## What a page has

| Part | Needed? | What it does |
| --- | --- | --- |
| `id` | Yes | A short name, different from the others. Small letters, numbers and dashes |
| `draw(root, S, now, orient)` | Yes | Fills in the page. Runs every minute, when data arrives, and when the screen turns |
| `mount(root)` | No | Builds the empty boxes. Runs once |
| `seconds` | No | How long the page stays up. Normally 20 |

`draw` gets:

- `root`: the page's own element. Stay inside it.
- `S.data`: the latest data, or `null` before the first load. Always check it.
- `now`: the time, in milliseconds.
- `orient`: `'land'` (1024 × 768) or `'port'` (768 × 1024). The page is scaled to fit any screen, so plain pixel sizes are fine.

`S.data` holds:

| Field | What is in it |
| --- | --- |
| `weather.data` | `temp`, `code`, `daily[]` (`date`, `max`, `min`, `sunrise`, `sunset`), `hourly[]` (`t`, `uv`) |
| `calendar.events[]` | `title`, `location`, `start`, `end`, `allDay`, `kind` (`kad` work, `fam` family, `per` personal), `big`, `birthday` |
| `shopping.items[]` | Plain text items |

Each of the three also has a `status`. Show a friendly message when it is not `ok` or `stale`. `scripts/demo-data.mjs` shows a full example.

## Helpers

From `../page-kit.js`:

- `el(tag, class, text)` makes an element.
- `q(root, selector)` finds one.
- `fit(element, maxHeight, biggest, smallest)` shrinks text until it fits.

From `../tz.js`: `parts`, `dateKey`, `addDays`, `fmt12` and `fmtHM`. Use these for dates and times. They follow your home time zone, even when the tablet is set to another one.

## Ready-made styles

These follow the light and dark looks by themselves:

| Class | Looks like |
| --- | --- |
| `ds-hero` | The one loud block. Use one per page |
| `ds-block` | A quiet block |
| `ds-head` | A giant headline |
| `ds-title` | A title |
| `ds-label` | Small spaced capitals |
| `ds-quiet` | Softer text |
| `page-hero`, `page-list`, `page-row` | Layout for a big block with rows below |

Put your own styles in `public/css/app.css`, and use the colours from `theme.css` (like `var(--ink)`).

## Two rules

- **Use `textContent`, never `innerHTML`.** Event titles come from other people. Inline styles and scripts in HTML are blocked too.
- **Files in `public/` can be read by anyone.** Keep private names, dates and keys out of them.

## Data from somewhere new

The browser may only talk to your own server. To show something new, like bus times:

1. Fetch it in the Worker. Copy the shape of `src/weather.ts`, which keeps a copy for 10 minutes and serves the old one when the source is down.
2. Add it next to `weather` in the `/api/data` reply in `src/worker.ts`. That reply needs a login.
3. Add made-up values to `scripts/demo-data.mjs`.
