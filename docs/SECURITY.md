# Security

## Rules

- Static files in `public/` are public. They hold no personal data and no secrets.
- Every `/api/*` route needs a check on the server, except `POST /api/login`.
  - `GET /api/data`: login cookie.
  - `POST /api/shopping`: bearer token (`SHOPPING_TOKEN`). The token cannot read anything. A login cookie cannot write the list.
  - `POST /api/login`: needs the right `DASH_KEY` and a matching `Origin` header.
- A missing or too-short secret makes the route fail closed with an error. It never runs without the check.
- Event and shopping text is untrusted. The screen draws it with `textContent` only. There is no `innerHTML` (a test checks this).
- No secret, calendar link or event text goes into logs or error replies.
- Headers on every response, static files too: strict CSP (own files only, no inline script, no inline style), `nosniff`, `Referrer-Policy: no-referrer`, HSTS, `frame-ancestors 'none'`, `X-Robots-Tag: noindex`. API replies also have `Cache-Control: no-store`.
  Static files get them from `public/_headers`. API replies get them from the Worker. A test checks both say the same.
- Body limits: login 1 KB, shopping 64 KB.
- `DASH_KEY`, `SESSION_SECRET` and `SHOPPING_TOKEN` are trimmed. If any two are equal, or one is blank, every route fails closed.
- All `DEV_*` settings are ignored unless the request host is exactly `localhost` or `127.0.0.1`. The Worker decides this and passes it to the Durable Object.
- Logs hold fixed words only (like `timeout` or `http`). They never hold error messages from fetch or the calendar parser, because those can hold a link or event text.
- Calendar fetches follow redirects by hand: at most 3, `https` only.
- Each section of `/api/data` has its own short time limit.
- Short titles: only the title text of a long event goes to Workers AI, in your own Cloudflare account (no time, place, people or notes). Titles come from invites sent by strangers, so they are treated as data, never as orders. The AI answer is only used if every word is a title word, another form of one, two neighbours joined ("pick ups" to "pickups"), their initials ("AGM"), or from a short fixed list. "Not" words, "cancelled", "cancel" and "postponed" must match the title, and signs or emoji the AI adds are removed. This stops invented names and numbers and known "not" words. It cannot prove that every rewording is perfect. At most 20 new titles a refresh and 200 a day are sent. Anything else is dropped and a plain rule shortens the title. Titles and answers are never logged. `SHORT_TITLES=off` turns this off.

## Crypto, and where it is used

| Use | What | Where |
| --- | --- | --- |
| Compare keys and tokens | SHA-256 of both sides, then constant-time compare (`crypto.subtle.timingSafeEqual` in Workers) | `src/auth.ts` |
| Login cookie signature | HMAC-SHA-256 with `SESSION_SECRET`, checked with `crypto.subtle.verify` | `src/auth.ts` |
| Cookie format | `v1.<expiry>.<signature>`. The `v1` lets us change the method later without breaking things | `src/auth.ts` |
| Short title cache key | SHA-256 of version + model + title (hex), so the title is not in the key | `src/calendar/titles.ts` |
| Calendar store key | SHA-256 of kind + link (hex), so the link is not stored | `src/calendar/index.ts` |
| Transport | `https` only (Cloudflare). HSTS is on | Cloudflare, `_headers` |

All crypto is the platform's Web Crypto. Nothing is hand-made. No public-key crypto is used by this app, so the hybrid quantum-safe rule does not apply yet. TLS to Cloudflare is Cloudflare's.

The cookie is `__Host-dash`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`. Life about 1 year. It is renewed when under half its life is left.
Local `http` dev uses a plain cookie called `dash` only when `DEV_INSECURE_COOKIE=1` is set. Never set that in production.

## Where each secret lives

All of these live as Cloudflare Worker secrets (`npx wrangler secret put NAME`). They are never in git. `.dev.vars*` and `.env*` are ignored by git.

| Secret | What it does | Also kept | How to rotate |
| --- | --- | --- | --- |
| `DASH_KEY` | Unlocks the screen | Your password manager. Paste it into the unlock box. (The old `#k=` link still works but Safari may keep it in history, so do not use it) | Make a new one, `wrangler secret put DASH_KEY`. Old logged-in iPads keep working until their cookie ends. To cut them off, rotate `SESSION_SECRET` too |
| `SESSION_SECRET` | Signs cookies | Nowhere else | `wrangler secret put SESSION_SECRET`. Every cookie stops working. Unlock the iPad again |
| `SHOPPING_TOKEN` | Lets the phone write the list | Inside your iOS Shortcut | `wrangler secret put SHOPPING_TOKEN`, then edit the Shortcut header |
| `CALENDARS` | Calendar links and your emails | Your password manager | Make a new secret address in Google or Outlook (this kills the old link), then `wrangler secret put CALENDARS` |
| `TIMEZONE`, `LATITUDE`, `LONGITUDE` | Where home is. Not keys, but private | Nowhere else | Set a new value |

Use `openssl rand -hex 32` for new values.

## Known limits

- **A calendar link is a password.** Anyone who has the link can read that whole calendar. Google and Outlook cannot limit it. Treat the `CALENDARS` secret as private. Rotate the link in Google or Outlook if it leaks.
- Calendar events are stored in one SQLite-backed Durable Object (`CalendarStore`, one named instance). Each calendar is kept under the SHA-256 of its kind and link, so the link is never stored and a changed link never shows old events. Entries for calendars you removed are deleted at the next refresh. A failing calendar keeps its last good copy. The data is not encrypted by this app. Weather and the shopping list stay in KV.
- The page keeps the last good reply in `sessionStorage` (this tab only, gone when the tab closes) so the nightly reload does not blank the screen. It is cleared if the server says you are logged out.
- The page also keeps your time zone name and the light/dark choice in `localStorage` on that device, so the clock is right before the first load. They stay after a logout.
- Anyone who has the `DASH_KEY` can read the screen's data. The key is 256 bits, so guessing is not realistic, but there is no lock-out or rate limit on login.
- The Home Screen app and Safari do not share cookies. You unlock each one.
- The iPad shows event text on screen. Anyone who sees the screen sees the events.
- `ical.js` parses calendar text from outside. A hostile feed could cost CPU or memory. Feeds are capped at 20 MB, and a text scan removes most of the feed before parsing.
- Calendar refresh runs in the Durable Object's alarm, not in a page request, so a big feed does not slow the screen. The alarm has its own CPU allowance. If a refresh fails, the last good copy is served and the next ask after 10 minutes tries again.
- Dev-only switches (`DEV_INSECURE_COOKIE`, `DEV_WEATHER_URL`) weaken checks. They exist only to be set in `.dev.vars`. Do not set them as production secrets.
- Weather comes from Open-Meteo with no key. Your server sends it the `LATITUDE`, `LONGITUDE` and `TIMEZONE` you set. Two decimals is about a kilometre, which is close enough.
- `npm run demo` serves made-up data without a login. It only listens on this computer.
