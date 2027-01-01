# Ambient Dash

**Got an old iPad in a drawer? Turn it into the family calendar on the wall.**

Today, this week, the weather and the shopping list, in type big enough to read from across the kitchen. It turns the pages by itself. Nobody has to touch it.

![Two iPads: Today in the light look, This week in the dark look](docs/images/hero.png)

- 🕙 **A big clock on every page.** Always in the same corner, so one glance is enough.
- 📅 **Your real calendars.** Google and Outlook, side by side. The same event in two calendars shows once.
- 🌗 **Paper by day, slate by night.** It switches at your own sunset. Press and hold the screen to pick a look yourself.
- 🔄 **Any way up.** Landscape and portrait both work.
- 🛒 **Shopping list from iPhone Reminders.** "Hey Siri, add milk" ends up on the wall.
- ☀️ **Weather in plain words.** "Feels nice." Plus when you need sunscreen.
- 🌤️ **Tomorrow page.** The expected high, how it will feel, and the UV chart. With no forecast, the page is skipped.
- ⏳ **Countdown page.** Put an hourglass in an event title and it counts down the days.
- 💸 **Bills list.** All-day events like "Rent $1,800" become a small, quiet list on the Week page.
- ✂️ **Short titles.** Long invite titles are cut to 4 words or fewer.
- 🔒 **Private.** It runs in your own Cloudflare account, behind your own key. No ads, no tracking.
- 🧩 **Easy to change.** Plain HTML, CSS and JavaScript. A new page is one small file.

| Today | This week |
| --- | --- |
| ![Today](docs/images/today.png) | ![This week](docs/images/week.png) |
| **Weather** | **Shopping** |
| ![Weather](docs/images/weather.png) | ![Shopping](docs/images/shopping.png) |
| **Countdown** | **Countdown, dark** |
| ![Countdown](docs/images/countdown.png) | ![Countdown, dark](docs/images/countdown-dark.png) |

<details>
<summary><b>See the dark look</b></summary>

| | |
| --- | --- |
| ![Today, dark](docs/images/today-dark.png) | ![This week, dark](docs/images/week-dark.png) |
| ![Weather, dark](docs/images/weather-dark.png) | ![Shopping, dark](docs/images/shopping-dark.png) |

</details>

Every event in these pictures is made up.

## Try it in one minute

You need [Node](https://nodejs.org) 24. No account, no keys.

```sh
git clone https://github.com/mrjk05/ambient-dash.git
cd ambient-dash
npm install
npm run demo
```

Open <http://localhost:8788>. Tap the right half for the next page, the left half to go back.

## Put it on your wall

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a tablet with a modern browser. It is built for, and used on, an iPad (6th generation, iPadOS 17).

**1. Put it online**

```sh
npx wrangler login
npm run deploy
```

The first deploy creates the storage for you and prints your address. The screen stays locked until the next step is done.

**2. Make three keys**

```sh
openssl rand -hex 32   # DASH_KEY
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 24   # SHOPPING_TOKEN
```

**3. Save your settings**

Run this once for each name in the [settings table](#settings), and paste the value when it asks:

```sh
npx wrangler secret put DASH_KEY
```

**4. Unlock the iPad**

Open your address in Safari, add it to the Home Screen, open it from there, and paste your `DASH_KEY`. Set **Auto-Lock** to **Never** and keep it plugged in.

The [full setup guide](docs/SETUP.md) has where to find your calendar links and how to build the iPhone Shortcut for the shopping list.

## Countdown, bills and short titles

**Countdown.** Put ⏳ (or ⌛) anywhere in an event title, like `⏳ Beach holiday`. The Countdown page shows the days left, up to a year ahead. The hourglass is hidden on screen. With no hourglass events, the page is skipped.

**Bills.** Make an **all-day** event with a dollar amount at the end of the title: `Gym - $43` or `Rent $1,800`. It does not show as an event. The Week page gets a small list beside the clock, like `Fri Insurance $86` and `Mon Rent $1,800`, for the next 7 days. It has 4 rows. With more bills, the last row says `+2 more`. A timed event with a `$` is not a bill.

**Short titles.** Titles over 4 words are cut down, so they fit big on the wall: "Remember we should not water the new lawn" becomes "Don't water lawn".

- It uses Cloudflare Workers AI. The free tier is plenty. Each new title is asked once, then remembered.
- **Only the title is sent.** No time, place, people or notes.
- Every word the AI gives back is checked against the title. If it does not pass, a plain rule shortens the title instead.
- Off switch: set `SHORT_TITLES` to `off` (see [SETUP](docs/SETUP.md)) and titles stay as they are.
- `npm run dev` with the AI binding calls the real AI, even on your computer.

## Settings

Everything personal lives in your Cloudflare account, never in the code.

| Name | Needed? | What it is | Example |
| --- | --- | --- | --- |
| `DASH_KEY` | Yes | Unlocks the screen | 64 random characters |
| `SESSION_SECRET` | Yes | Keeps the iPad logged in | 64 different random characters |
| `SHOPPING_TOKEN` | For shopping | Lets your phone send the list. It cannot read anything | 48 random characters |
| `CALENDARS` | For events | Your calendar links, as one line of JSON | See below |
| `TIMEZONE` | Yes, unless you live in Sydney | Your time zone, [by its full name](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) | `Europe/London` |
| `SHORT_TITLES` | No | `off` turns short titles off | `off` |
| `LATITUDE`, `LONGITUDE` | Yes, unless you live in Sydney | Where the weather is for. Two decimals is plenty | `51.51` and `-0.13` |

`CALENDARS` looks like this:

```json
{"me":["you@example.com"],"calendars":[{"name":"Work","kind":"work","url":"https://..."},{"name":"Home","kind":"family","url":"https://..."}]}
```

- `kind` is `work`, `family` or `personal`. It picks the dot on the Week page.
- `name` is the label people see.
- `me` is your own email addresses, so events you said no to are left out.

## Make it yours

| I want to… | Open this |
| --- | --- |
| Change the page order, drop a page, or keep one up longer | [`public/js/pages.js`](public/js/pages.js) |
| Change the colours | [`public/css/theme.css`](public/css/theme.css) |
| Change words like "Feels nice" | [`public/js/feel-table.js`](public/js/feel-table.js) |
| Change sizes and spacing | [`public/css/app.css`](public/css/app.css) |
| Add my own page | [The page guide](docs/PAGES.md) |

### Add your own page

A page is one small file with two jobs: build the boxes once, then fill them in. Save this as `public/js/pages/dinner.js`:

```js
import { el, q } from '../page-kit.js';

export const dinner = {
  id: 'dinner',
  mount(root) {
    const box = el('div', 'ds-hero page-hero');
    box.append(el('div', 'ds-title', 'Tonight'), el('div', 'ds-head what'));
    root.append(box);
  },
  draw(root) {
    q(root, '.what').textContent = 'Tacos';
  },
};
```

Then add two lines to `public/js/pages.js`:

```js
import { dinner } from './pages/dinner.js';   // at the top

  dinner,                                     // in the PAGES list
```

It joins the slideshow, in both looks and both directions. There is a small [example page](public/js/pages/sleeps.js) to copy (how many sleeps until a fixed date). It is off by default. The Countdown page that reads your calendar is [`public/js/pages/countdown.js`](public/js/pages/countdown.js).

## How it works

```
Google / Outlook ─┐
Weather ──────────┼─▶  Your Cloudflare Worker  ─▶  The iPad
iPhone Reminders ─┘
```

- `src/` is the server: login, weather, shopping, and `src/calendar/` for reading calendars.
- `public/` is the screen. There is no build step.
- `scripts/` is the demo.
- `test/` is the tests.

The iPad asks for fresh data every 5 minutes. The server reads your calendars again when its copy is over 10 minutes old. If one calendar breaks, the screen keeps its last good copy and tells you.

## Work on it

```sh
cp .dev.vars.example .dev.vars   # fill in the keys
npm run dev                      # the real thing, on your computer
npm test
npm run typecheck
```

## Safety

A calendar link works like a password, so keep it out of code, chats and screenshots. [docs/SECURITY.md](docs/SECURITY.md) explains what is stored, where, and how to change a key.

## Credits

Weather by [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Their free service is for non-commercial use. Calendar reading by [ical.js](https://github.com/kewisch/ical.js).

[MIT licence](LICENSE). Build something fun with it.
