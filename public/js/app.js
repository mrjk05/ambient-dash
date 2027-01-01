// The dashboard: slideshow, data loading, clock, theme, wake lock.
import { parseMode, parseOverride, pickTheme, sunClock, THEME_COLORS } from './theme.js';
import { keepCalendar } from './select.js';
import { PAGES } from './pages.js';
import { buildPages, pickShown } from './page-kit.js';
import { fmtHM, minutesOfDay, setTimeZone } from './tz.js';

const FETCH_MS = 5 * 60000;
const FETCH_TIMEOUT_MS = 20000;
const SIZE = { land: [1024, 768], port: [768, 1024] };

const root = document.documentElement;
const frame = document.getElementById('frame');
const clock = document.getElementById('clock');
const unlock = document.getElementById('unlock');
const pages = buildPages(PAGES, frame);

const S = { data: null, lastOk: 0 };
let lastLoadFailed = false;
let pollTimer = 0;
let pollStep = 0;

/* The last good reply survives the nightly reload (this tab only, cleared when the tab closes). */
function saveLast() {
  try { sessionStorage.setItem('dash.last', JSON.stringify({ data: S.data, lastOk: S.lastOk })); } catch (e) { /* ignore */ }
}
function clearLast() {
  try { sessionStorage.removeItem('dash.last'); } catch (e) { /* ignore */ }
}
/** Days and clock times follow the home zone from the server, not the iPad's own setting. */
function useHomeZone() {
  if (S.data && setTimeZone(S.data.timeZone)) {
    try { localStorage.setItem('dash.tz', S.data.timeZone); } catch (e) { /* ignore */ }
  }
}
function restoreLast() {
  try {
    const v = JSON.parse(sessionStorage.getItem('dash.last') || 'null');
    if (v && v.data && Number.isFinite(v.lastOk)) {
      S.data = v.data;
      S.lastOk = v.lastOk;
      useHomeZone();
    }
  } catch (e) { /* ignore */ }
}
// Before the first reply: the zone from last time, else the iPad's own.
try {
  setTimeZone(localStorage.getItem('dash.tz')) || setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
} catch (e) { /* keep the default */ }
let orient = 'land';
let current = 0;
let timer = 0;
let theme = root.getAttribute('data-theme') || 'eink';
let override = parseOverride(location.search);
let mode = 'auto';
try { mode = parseMode(localStorage.getItem('dash.mode')); } catch (e) { /* stay on auto */ }
const startedAt = Date.now();

/* ---------- layout ---------- */
function fitFrame() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const next = w >= h ? 'land' : 'port';
  const changed = next !== orient;
  orient = next;
  frame.classList.remove('land', 'port');
  frame.classList.add(orient);
  const [fw, fh] = SIZE[orient];
  frame.style.transform = 'scale(' + Math.min(w / fw, h / fh) + ')';
  return changed;
}

/* ---------- theme ---------- */
function rememberedSun() {
  try {
    const v = JSON.parse(localStorage.getItem('dash.sun') || 'null');
    if (v && Number.isFinite(v.riseMin) && Number.isFinite(v.setMin)) return v;
  } catch (e) { /* ignore */ }
  return null;
}
const SWAP_MS = 400; // same as the #frame opacity fade in app.css
let swapTimer = 0;
function paintTheme() {
  root.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
  frame.classList.remove('swap');
}
function applyTheme(name) {
  if (name === theme) return;
  theme = name;
  clearTimeout(swapTimer);
  if (root.classList.contains('notrans')) paintTheme(); // first paint: no fade
  else {
    frame.classList.add('swap');
    swapTimer = setTimeout(paintTheme, SWAP_MS);
  }
  if (!override) {
    try { localStorage.setItem('dash.theme', name); } catch (e) { /* ignore */ }
  }
}
function updateTheme(now) {
  const w = S.data && S.data.weather && S.data.weather.data;
  const sun = sunClock(w ? w.daily : null, now, rememberedSun());
  if (sun.source === 'today' || sun.source === 'last') {
    try { localStorage.setItem('dash.sun', JSON.stringify({ riseMin: sun.riseMin, setMin: sun.setMin })); } catch (e) { /* ignore */ }
  }
  applyTheme(pickTheme(override, mode, now, sun));
}

/* ---------- drawing ---------- */
const drawn = new Map();
function draw(force) {
  const now = Date.now();
  updateTheme(now);
  clock.textContent = fmtHM(now);
  const minute = Math.floor(now / 60000);
  pages.forEach((p, i) => {
    const key = minute + '|' + orient + '|' + S.lastOk + '|' + (S.data ? S.data.generatedAt : 0);
    if (!force && drawn.get(i) === key) return;
    drawn.set(i, key);
    try {
      p.draw(p.el, S, now, orient);
    } catch (e) {
      console.error('draw failed', i, e && e.name);
    }
  });
}

/* ---------- unlock ---------- */
async function login(key) {
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}
function showUnlock(msg) {
  unlock.hidden = false;
  if (msg !== undefined) document.getElementById('unlock-msg').textContent = msg;
}

/* ---------- data ---------- */
let loading = false;
/** While the server is still reading the calendars, ask again soon, then a little slower each time. */
function schedulePoll() {
  clearTimeout(pollTimer);
  const loadingNow = S.data && S.data.calendar && S.data.calendar.status === 'loading';
  if (!loadingNow) {
    pollStep = 0;
    return;
  }
  const wait = Math.min(60000, 10000 * Math.pow(1.5, pollStep++));
  pollTimer = setTimeout(load, wait);
}
async function load() {
  if (loading) return;
  loading = true;
  const ctl = new AbortController();
  const abort = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch('/api/data', { credentials: 'same-origin', cache: 'no-store', signal: ctl.signal });
    if (res.status === 401) {
      S.data = null;
      S.lastOk = 0;
      clearLast();
      lastLoadFailed = false;
      showUnlock();
      return;
    }
    if (!res.ok) throw new Error('http ' + res.status);
    const next = await res.json();
    next.calendar = keepCalendar(S.data && S.data.calendar, next.calendar);
    S.data = next;
    useHomeZone();
    S.lastOk = Date.now();
    lastLoadFailed = false;
    saveLast();
    unlock.hidden = true;
    draw(true);
  } catch (e) {
    // Keep what we have. The pages show "Updated ... ago" once it is old.
    lastLoadFailed = true;
    draw(true);
  } finally {
    clearTimeout(abort);
    loading = false;
    schedulePoll();
  }
}

/* ---------- slideshow ---------- */
function show(i) {
  current = (i + pages.length) % pages.length;
  pages.forEach((p, n) => p.el.classList.toggle('active', n === current));
}
function restartTimer() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    show(pickShown(pages, current + 1, 1, S, Date.now()));
    restartTimer();
  }, pages[current].seconds * 1000);
}

/* ---------- wake lock ---------- */
let lock = null;
async function keepAwake() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (lock && !lock.released) return;
    lock = await navigator.wakeLock.request('screen');
  } catch (e) { /* fails silently */ }
}

/* ---------- every minute ---------- */
function nightlyReload(now) {
  const m = minutesOfDay(now);
  if (m >= 210 && m < 240 && now - startedAt > 6 * 3600000 && navigator.onLine && !lastLoadFailed) location.reload();
}
function tick() {
  draw(false);
  nightlyReload(Date.now());
}
function scheduleTick() {
  const wait = 60000 - (Date.now() % 60000) + 250;
  setTimeout(() => {
    tick();
    scheduleTick();
  }, wait);
}

/* ---------- start ---------- */
async function start() {
  fitFrame();
  show(0);
  restoreLast();
  show(pickShown(pages, 0, 1, S, Date.now()));
  const m = /^#k=(.+)$/.exec(location.hash);
  if (m) {
    // Take the key out of the address bar straight away, then use it once.
    history.replaceState(null, '', location.pathname + location.search);
    let key = m[1];
    try { key = decodeURIComponent(key); } catch (e) { /* use as is */ }
    if (!(await login(key))) showUnlock('That key did not work.');
  }
  draw(true);
  await load();
  setTimeout(() => root.classList.remove('notrans'), 100);
  restartTimer();
  scheduleTick();
  setInterval(load, FETCH_MS);
}

window.addEventListener('resize', () => {
  fitFrame();
  draw(true);
});
window.addEventListener('orientationchange', () => setTimeout(() => { fitFrame(); draw(true); }, 150));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    keepAwake();
    load();
    draw(false);
  }
});
/* ---------- light / dark menu: press and hold anywhere ---------- */
const HOLD_MS = 600;
const MENU_IDLE_MS = 15000;
const stage = document.getElementById('stage');
const menu = document.getElementById('menu');
let holdTimer = 0;
let menuTimer = 0;
let holdAt = null;
let swallowClick = false;
let menuArmed = false;
function cancelHold() {
  clearTimeout(holdTimer);
  holdAt = null;
}
function openMenu() {
  menuArmed = false;
  clearTimeout(timer); // the slideshow waits while the menu is open
  const on = override || mode;
  menu.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === on)));
  menu.hidden = false;
  clearTimeout(menuTimer);
  menuTimer = setTimeout(closeMenu, MENU_IDLE_MS);
}
function closeMenu() {
  clearTimeout(menuTimer);
  menu.hidden = true;
  restartTimer();
}
stage.addEventListener('pointerdown', (ev) => {
  cancelHold();
  swallowClick = false;
  if (!unlock.hidden || !ev.isPrimary || ev.button !== 0) return;
  holdAt = { x: ev.clientX, y: ev.clientY };
  holdTimer = setTimeout(() => {
    cancelHold();
    swallowClick = true; // lifting the finger must not also change the page
    openMenu();
  }, HOLD_MS);
});
window.addEventListener('pointermove', (ev) => {
  if (holdAt && Math.hypot(ev.clientX - holdAt.x, ev.clientY - holdAt.y) > 15) cancelHold();
});
window.addEventListener('pointerup', cancelHold);
window.addEventListener('pointercancel', cancelHold);
stage.addEventListener('contextmenu', (ev) => ev.preventDefault());
menu.addEventListener('contextmenu', (ev) => ev.preventDefault());
// Letting go of the opening press can "click" whatever is now under the finger. Only a fresh press counts.
menu.addEventListener('pointerdown', (ev) => {
  menuArmed = true;
  if (ev.target === menu) {
    swallowClick = true; // the same tap must not also change the page
    closeMenu();
  }
});
menu.querySelectorAll('button').forEach((b) => b.addEventListener('click', (ev) => {
  if (!menuArmed && ev.detail !== 0) return; // detail 0 is a keyboard press
  mode = parseMode(b.dataset.mode);
  try { localStorage.setItem('dash.mode', mode); } catch (e) { /* lasts until the next reload */ }
  if (override) {
    override = null;
    history.replaceState(null, '', location.pathname);
  }
  updateTheme(Date.now());
  closeMenu();
}));

stage.addEventListener('click', (ev) => {
  if (swallowClick) { swallowClick = false; return; }
  if (!unlock.hidden) return;
  keepAwake();
  const dir = ev.clientX < window.innerWidth / 2 ? -1 : 1;
  show(pickShown(pages, current + dir, dir, S, Date.now()));
  restartTimer();
});
document.getElementById('unlock-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = document.getElementById('unlock-key');
  const key = input.value.trim();
  if (!key) return;
  document.getElementById('unlock-msg').textContent = 'Checking…';
  if (await login(key)) {
    input.value = '';
    document.getElementById('unlock-msg').textContent = '';
    await load();
    keepAwake();
  } else {
    document.getElementById('unlock-msg').textContent = 'That key did not work.';
  }
});

start();
keepAwake();
