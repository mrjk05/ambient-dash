# Setup, step by step

You need: a Cloudflare account, this repo, Node 24, and the iPad.
Run `npm install` and `npx wrangler login` first.
Menu names below are from memory. Anything marked **(not verified)** may look different on your screen.

## 1. Make the keys

Run these three. Keep the output private.

```sh
openssl rand -hex 32   # DASH_KEY: unlocks the screen
openssl rand -hex 32   # SESSION_SECRET: signs the login cookie
openssl rand -hex 24   # SHOPPING_TOKEN: lets your phone write the shopping list
```

## 2. Put it online

```sh
npm run deploy
```

The first deploy creates the storage (a KV namespace and a Durable Object). Wrangler prints your address, like `https://ambient-dash.<your-name>.workers.dev`.
Until step 4 is done, the screen cannot be unlocked and no data is served.

## 3. Get your calendar links

A calendar link is like a password. Anyone who has it can read that calendar. Do not share it.

### Google Calendar (secret iCal address)

1. Open Google Calendar on a computer.
2. Next to the calendar name, open the three dots, then **Settings and sharing**. **(not verified)**
3. Scroll to **Integrate calendar**.
4. Copy **Secret address in iCal format**. It ends in `.ics`.
5. If you do not see it: a Google Workspace admin can switch this off. Ask the admin.

### Outlook calendar (published ICS link)

1. Open Outlook on the web.
2. **Settings**, then **Calendar**, then **Shared calendars**. **(not verified)**
3. Under **Publish a calendar**, pick the calendar and the permission **Can view all details**.
4. Press **Publish**. Copy the **ICS** link.
5. If you cannot publish: the organisation admin may have switched it off.

`webcal://` links are fine. They are turned into `https://`. Plain `http://` links are refused.

## 4. Save your settings

For each secret, run the command and paste the value when asked:

```sh
npx wrangler secret put DASH_KEY
npx wrangler secret put SESSION_SECRET
npx wrangler secret put SHOPPING_TOKEN
npx wrangler secret put CALENDARS
npx wrangler secret put TIMEZONE
npx wrangler secret put LATITUDE
npx wrangler secret put LONGITUDE
```

`TIMEZONE` is a full name like `Europe/London`. `LATITUDE` and `LONGITUDE` are plain numbers like `51.51` and `-0.13`.
Without them you get Sydney time and Sydney weather. A value that is not valid is ignored, and the server log says which one.
They are saved as secrets so your home is not in the code, and so a deploy never wipes them.

The three keys must all be different from each other. If two are the same, or one is blank, the server refuses to run.

`CALENDARS` is JSON. **Paste it as ONE line** at the prompt of `npx wrangler secret put CALENDARS`.
A line break in the middle can cut the paste short.
`kind` is `work`, `family` or `personal`.
`name` is the label shown on the Week page legend. Without a name it shows Work, Family or Personal.
`me` is your own email addresses. They are used to skip events you declined, and to tell if someone else is invited.

One line to paste (change the values):

```text
{"me":["you@example.com"],"calendars":[{"name":"Work","kind":"work","url":"https://calendar.google.com/calendar/ical/.../basic.ics"},{"name":"Home","kind":"family","url":"https://calendar.google.com/calendar/ical/.../basic.ics"},{"name":"Me","kind":"personal","url":"https://outlook.office365.com/owa/calendar/.../calendar.ics"}]}
```

If a secret is missing or too short, the server says it is not set up. It never runs half-open.
Minimum lengths: `DASH_KEY` and `SESSION_SECRET` 32 characters, `SHOPPING_TOKEN` 24.
If `CALENDARS` is not set, Today and Week say "Calendars not connected yet".

### Short titles (optional)

Titles over 4 words are shortened with Cloudflare Workers AI. `wrangler.jsonc` already has the binding:

```jsonc
"ai": { "binding": "AI" }
```

Nothing else to do. It uses the free tier, and each title is asked once. Only the title text is sent.

- Turn it off: `npx wrangler secret put SHORT_TITLES` and type `off`. Titles then stay as they are.
- Do not want Workers AI at all: delete the `"ai"` line. A plain rule shortens titles instead.
- `npm run dev` with the binding calls the **real** AI, from your computer. It can use your free allowance.

### Countdown and bills

- Countdown: put ⏳ or ⌛ in an event title. It is looked up to a year ahead.
- Bills: an all-day event with `$` and a number in the title, like `Gym - $43`.

## 5. Unlock the iPad

**Best way:** open `https://<your address>/` in Safari on the iPad. The unlock box appears. Paste the `DASH_KEY` and press **Unlock**.

**Not recommended:** opening `https://<your address>/#k=<DASH_KEY>`. The page removes the key from the address bar at once, but Safari may already have saved the link in its history. Use the paste box.

After you unlock:

1. The page logs in.
2. The login lasts about a year and renews itself.
3. If you add the page to the Home Screen (next step), the Home Screen app does **not** share Safari's login. It will show an unlock screen. Paste the `DASH_KEY` into the box and press **Unlock**. You do this once. The login lasts about a year and renews itself.

## 6. Home Screen and always on

1. In Safari, tap the Share button, then **Add to Home Screen**. **(not verified)**
2. Open Dash from the Home Screen icon.
3. Settings, **Display & Brightness**, **Auto-Lock**, **Never**. **(not verified)** Without this the iPad sleeps.
4. Keep the iPad plugged in.
5. The page asks the iPad to stay awake. This may not work in Home Screen apps on older iPadOS, so step 3 matters.

On the first load the pages may say "Loading calendars" for a few seconds. The page asks again every 10 seconds or so.

Tap the right half of the screen for the next page. Tap the left half for the previous page.
Press and hold for the light and dark menu: Auto (follows the sun), Light or Dark. The choice is saved on that device.

## 7. Shopping list from iPhone Reminders (iOS Shortcut)

The Shortcut sends your unticked reminders to the dash. The dash then shows them.

**Build it** (Shortcuts app; action names are from memory **(not verified)**):

1. New Shortcut. Name it "Send shopping".
2. Add **Find Reminders**. Filters: **List** is your shopping list, and **Is Not Completed**.
3. Add **Combine Text**. Input: the reminders from step 2 (tap it and pick **Title**). Separator: **New Lines**.
4. Add **Get Contents of URL**.
   - URL: `https://<your address>/api/shopping`
   - Method: **POST**
   - Header: `Authorization` = `Bearer <SHOPPING_TOKEN>`
   - Request Body: **JSON**, with one **Text** field named `items`, set to the combined text.
5. Run it once. Open the Shopping page on the iPad.

An empty list is fine. It shows "All done". Until the first send, the page says "No list yet".
The list is replaced every time, so ticked items disappear on the next send.
Limits: 100 items, 80 characters each. Longer ones are cut.

**Make it run by itself:**

1. In Shortcuts, open the **Automation** tab. **(not verified)**
2. New Automation. Pick **App**, then **Reminders**, then **Is Closed**. Add a **Time of Day** one or two to catch items added by Siri or other people.
3. Choose **Run Immediately**, then pick "Send shopping".

The token can only write the list. It cannot read anything.

## 8. Rotate or fix things

See `docs/SECURITY.md`.
