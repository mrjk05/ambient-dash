// Draws the four built-in pages. Everything from events, items and weather goes in with textContent only.
import { ageText, billsFit, shoppingFit, splitQty } from './fmt.js';
import { billsView, dayLabel, downNote, kindNames, timeLabel, todayView, untilLabel, weekView } from './select.js';
import { DAY_NAMES, fmtHM, parts } from './tz.js';
import { el, fit, fitWidth, kindIcon, q, svg } from './page-kit.js';
import { feelPhrase } from './feel.js';
import { describe, isDayAt, todayEntry, uvView, weatherUsable, BAR_COUNT } from './weather-calc.js';

function calendarMessage(S) {
  const c = S.data && S.data.calendar;
  if (!c) return 'Loading…';
  if (c.status === 'loading') return 'Loading calendars';
  if (c.status === 'not_connected') return 'Calendars not connected yet';
  if (c.status === 'error' || !Array.isArray(c.events)) return 'Calendar unavailable';
  return null;
}

function setNote(root, S) {
  const n = q(root, '.cnote');
  if (n) n.textContent = downNote(S.data && S.data.calendar);
}

export function setStale(root, updatedAt, now) {
  const n = q(root, '.stale');
  if (updatedAt && now - updatedAt > 30 * 60000) n.textContent = 'Updated ' + ageText(now - updatedAt) + ' ago';
  else n.textContent = '';
}

/** Swap the icon inside a slot (a span in index.html) for the kind's icon. */
function putIcon(slot, kind, names) {
  slot.hidden = !kind;
  slot.replaceChildren(...(kind ? [kindIcon(kind, names && names[kind])] : []));
}

/* ---------------- Today ---------------- */
export function renderToday(root, S, now, o) {
  const p = parts(now);
  const wd = DAY_NAMES[(new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7];
  q(root, '.dn').textContent = wd;
  q(root, '.dd').textContent = ' ' + p.d;
  fitWidth(q(root, '.ds-head'), o === 'port' ? 150 : 158, 90);

  const list = q(root, '.list');
  const quiet = q(root, '.quiet');
  list.replaceChildren();
  const msg = calendarMessage(S);
  const mkMsg = (text) => {
    const r = el('div', 'r ds-hero solo');
    const b = el('b', 'ds-title');
    const f = el('span', 'fit', text);
    b.append(f);
    r.append(b);
    list.append(r);
    return { r, f };
  };
  if (msg) {
    const { r, f } = mkMsg(msg);
    quiet.style.visibility = 'hidden';
    fit(f, r.clientHeight - 16, o === 'port' ? 44 : 56, 24);
    setStale(root, S.data && S.data.calendar && S.data.calendar.updatedAt, now);
    setNote(root, S);
    return;
  }
  quiet.style.visibility = '';
  const v = todayView(S.data.calendar.events, now);
  const names = kindNames(S.data.calendar.calendars);
  const rows = [];
  const titled = (b, e) => {
    const f = el('span', 'fit', e.title);
    f.prepend(kindIcon(e.kind, names[e.kind]));
    b.append(f);
    return f;
  };

  if (v.hero.mode === 'none') {
    // If a calendar is missing, we cannot say the day is empty.
    rows.push(mkMsg(downNote(S.data.calendar) ? 'No more events found' : 'Nothing else on today'));
  } else {
    const e = v.hero.event;
    const r = el('div', 'r ds-hero');
    r.append(el('em', '', v.hero.mode === 'now' ? 'NOW' : 'NEXT'));
    const b = el('b', 'ds-title');
    const f = titled(b, e);
    const sub = v.hero.mode === 'now' ? [untilLabel(e, now), e.detail] : ['at ' + fmtHM(e.start), e.detail];
    const text = sub.filter(Boolean).join(' · ');
    if (text) b.append(el('small', '', text));
    r.append(b);
    list.append(r);
    rows.push({ r, f, small: !!text });
  }
  for (const e of v.rows) {
    const r = el('div', 'r');
    const live = !e.allDay && e.start <= now;
    const em = el('em', e.allDay ? 'ad' : '', e.allDay ? 'ALL DAY' : live ? 'NOW' : fmtHM(e.start));
    r.append(em);
    const b = el('b', 'ds-title');
    const f = titled(b, e);
    r.append(b);
    list.append(r);
    rows.push({ r, f, small: false });
  }
  for (const x of rows) {
    const smallH = x.small ? x.r.querySelector('small').offsetHeight + 6 : 0;
    const isHero = x.r.classList.contains('ds-hero');
    const size = o === 'port' ? 44 : 50;
    fit(x.f, x.r.clientHeight - (isHero ? 28 : 10) - smallH, isHero && x.r.classList.contains('solo') ? size + 6 : size, 26);
  }

  const qq = q(root, '.q');
  qq.replaceChildren();
  if (v.tomorrow.length === 0) qq.append(el('span', '', 'Nothing on'));
  for (const e of v.tomorrow) {
    // A long title is cut, its time stays.
    const s = el('span', 'qi');
    s.append(kindIcon(e.kind, names[e.kind]), el('span', 'qn', e.title));
    if (!e.allDay) s.append(el('span', 'qt', fmtHM(e.start)));
    qq.append(s);
  }
  // Landscape: one line each, so make the letters a bit smaller before cutting a title.
  qq.style.fontSize = '';
  if (o === 'land') {
    const cut = () => [...qq.querySelectorAll('.qn')].some((n) => n.scrollWidth > n.clientWidth);
    for (let s = 27; s >= 23 && cut(); s--) qq.style.fontSize = s + 'px';
  } else {
    for (const s of qq.querySelectorAll('.qi')) s.classList.toggle('cut', s.offsetHeight > 3.5 * 1.12 * 25);
  }
  setStale(root, S.data.calendar.updatedAt, now);
  setNote(root, S);
}

/* ---------------- Week ---------------- */
export function renderWeek(root, S, now, o) {
  const msg = calendarMessage(S);
  const events = msg ? [] : S.data.calendar.events;
  const v = weekView(events, now);
  const names = kindNames(S.data && S.data.calendar && S.data.calendar.calendars);
  const legend = [...root.querySelectorAll('.lg em')];
  ['kad', 'fam', 'per'].forEach((k, i) => {
    if (!legend[i]) return;
    putIcon(q(legend[i], '.ico'), k, names);
    q(legend[i], '.nm').textContent = names[k];
  });
  q(root, '.range').textContent = v.range;
  const wk = q(root, '.wk');
  wk.replaceChildren();
  for (const d of v.days) {
    const c = el('div', 'ch' + (d.past ? ' past' : '') + (d.today ? ' today' : ''));
    c.append(el('i', '', d.letter), el('b', '', String(d.num)));
    if (d.kinds.length) {
      const mk = el('span', 'mk');
      for (const k of d.kinds) mk.append(kindIcon(k, names[k]));
      c.append(mk);
    }
    wk.append(c);
  }
  const grid = q(root, '.grid');
  const hero = q(root, '.hero');
  const tiles = [...root.querySelectorAll('.t')];
  const heroIco = q(hero, '.ico');
  let title;
  if (msg) {
    putIcon(heroIco, null);
    q(hero, '.day-l .ds-label').textContent = '';
    q(hero, '.allday').textContent = '';
    q(hero, '.hint').textContent = '';
    title = msg;
  } else if (!v.hero) {
    putIcon(heroIco, null);
    q(hero, '.day-l .ds-label').textContent = 'Coming up';
    q(hero, '.allday').textContent = '';
    q(hero, '.hint').textContent = downNote(S.data.calendar) ? 'Some events may be missing' : 'Nothing big in the next few days';
    title = downNote(S.data.calendar) ? 'None found' : 'All clear';
  } else {
    const e = v.hero;
    const dl = dayLabel(e, now);
    putIcon(heroIco, e.kind, names);
    q(hero, '.day-l .ds-label').textContent = dl.word === 'Today' || dl.word === 'Tomorrow' ? dl.word + ' · ' + dl.short : dl.short;
    q(hero, '.allday').textContent = timeLabel(e);
    q(hero, '.hint').textContent = [e.detail || e.location].filter(Boolean).join(' · ');
    title = e.title;
  }
  const solo = !msg && v.tiles.length === 0 || !!msg;
  grid.classList.toggle('solo', solo);
  q(root, '.side').hidden = solo;
  q(hero, '.fit').textContent = title;
  const used = solo ? [] : v.tiles;
  tiles.forEach((t, i) => {
    const e = used[i];
    t.classList.toggle('empty', !e);
    if (!e) return;
    const dl = dayLabel(e, now);
    putIcon(q(t, '.ico'), e.kind, names);
    q(t, '.dl .ds-label').textContent = dl.short;
    q(t, '.tm').textContent = timeLabel(e);
    q(t, '.fit').textContent = e.title;
    q(t, '.sb').textContent = [e.detail, e.location].filter(Boolean).join(' · ');
  });
  // The bills take space from the blocks, so they go in before anything is measured.
  drawBills(root, msg ? [] : billsView(events, now));
  // Sizes need the final layout.
  const tt = q(hero, '.tt');
  const heroMax = o === 'port' ? 90 : 92;
  fit(q(hero, '.fit'), tt.clientHeight, solo ? 64 : heroMax, 30);
  used.forEach((e, i) => {
    const t = tiles[i];
    const box = q(t, '.ds-title');
    fit(q(t, '.fit'), box.clientHeight, o === 'port' ? 44 : 46, 26);
    // Landscape has little room for the place: make it a bit smaller before cutting it.
    const place = q(t, '.sb');
    place.style.fontSize = '';
    if (o === 'land') for (let s = 18; s >= 16 && place.scrollWidth > place.clientWidth; s--) place.style.fontSize = s + 'px';
  });
  setStale(root, S.data && S.data.calendar && S.data.calendar.updatedAt, now);
  setNote(root, S);
}

/** The quiet Bills list beside the clock, one per row. With too many, the last row says "+2 more". */
function drawBills(root, bills) {
  const box = q(root, '.bills');
  const has = bills.length > 0;
  root.classList.toggle('has-bills', has);
  box.hidden = !has;
  box.replaceChildren();
  if (!has) return;
  const row = el('div', 'bl-row');
  const { shown, more } = billsFit(bills.length);
  for (const b of bills.slice(0, shown)) {
    const it = el('span', 'bl-it');
    it.append(el('span', 'bl-d', b.day), el('span', 'bl-n', b.name), el('b', 'bl-a', b.amount));
    row.append(it);
  }
  if (more) row.append(el('span', 'bl-more', '+' + more + ' more'));
  box.append(el('span', 'ds-label', 'Bills'), row);
}

/* ---------------- Weather ---------------- */
const ICONS = {
  sun: [['circle', { cx: 32, cy: 32, r: 11, fill: 'currentColor' }], ['path', { d: 'M32 6v8M32 50v8M6 32h8M50 32h8M13.6 13.6l5.7 5.7M44.7 44.7l5.7 5.7M13.6 50.4l5.7-5.7M44.7 19.3l5.7-5.7' }]],
  moon: [['path', { d: 'M40 8a24 24 0 1 0 16 40A20 20 0 0 1 40 8z', fill: 'currentColor' }]],
  partly: [['circle', { cx: 22, cy: 22, r: 8, fill: 'currentColor' }], ['path', { d: 'M22 5v4M6 22h4M10.5 10.5l3 3M33.5 10.5l-3 3' }], ['path', { d: 'M20 52h26a10 10 0 0 0 0-20 14 14 0 0 0-26-2 11 11 0 0 0 0 22z' }]],
  cloud: [['path', { d: 'M16 48h32a11 11 0 0 0 0-22 15 15 0 0 0-28-4 13 13 0 0 0-4 26z' }]],
  fog: [['path', { d: 'M8 20h48M14 32h36M8 44h48' }]],
  rain: [['path', { d: 'M16 36h32a10 10 0 0 0 0-20 14 14 0 0 0-26-3 12 12 0 0 0-6 23z' }], ['path', { d: 'M22 44l-3 9M33 44l-3 9M44 44l-3 9' }]],
  storm: [['path', { d: 'M16 34h32a10 10 0 0 0 0-20 14 14 0 0 0-26-3 12 12 0 0 0-6 23z' }], ['path', { d: 'M35 38l-8 10h9l-5 11' }]],
  snow: [['path', { d: 'M16 36h32a10 10 0 0 0 0-20 14 14 0 0 0-26-3 12 12 0 0 0-6 23z' }], ['path', { d: 'M22 46h.01M33 52h.01M44 46h.01', 'stroke-width': 8 }]],
};

function icon(name) {
  const s = svg('svg', { viewBox: '0 0 64 64', fill: 'none', stroke: 'currentColor', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  for (const [tag, attrs] of ICONS[name] || ICONS.cloud) s.append(svg(tag, attrs));
  return s;
}

const GEO = {
  land: { vw: 560, vh: 312, x0: 20.9, pitch: 37.7, ty: 48, th: 214, ly: 300 },
  port: { vw: 616, vh: 276, x0: 22.9, pitch: 41.7, ty: 46, th: 166, ly: 252 },
};

/** The UV chart. mode 'day' has no pill above the bars, so the empty space there is cut off. */
export function bars(view, o) {
  const g = GEO[o];
  const top = view.mode === 'day' ? g.ty : 0;
  const s = svg('svg', { class: 'bars', viewBox: `0 ${top} ${g.vw} ${g.vh - top}`, width: g.vw, height: g.vh - top });
  const n = view.bars.length;
  for (let i = 0; i < n; i++) s.append(svg('rect', { class: 'tr', x: (g.x0 + i * g.pitch).toFixed(1), y: g.ty, width: 28, height: g.th, rx: 14 }));
  view.bars.forEach((b, i) => {
    const h = Math.max(8, Math.min(1, b.uv / 11) * g.th);
    s.append(svg('rect', { class: 'b ' + b.band, x: (g.x0 + i * g.pitch).toFixed(1), y: (g.ty + g.th - h).toFixed(1), width: 28, height: h.toFixed(1), rx: 14 }));
  });
  if (view.marker !== null) {
    const bx = g.x0 + view.marker * g.pitch;
    const cx = bx + 14;
    s.append(svg('rect', { class: 'ring', x: (bx - 3).toFixed(1), y: g.ty - 3, width: 34, height: g.th + 6, rx: 17 }));
    s.append(svg('rect', { class: 'pill', x: (cx - 46).toFixed(1), y: 0, width: 92, height: 32, rx: 16 }));
    s.append(svg('text', { class: 'pt', x: cx.toFixed(1), y: 24, 'text-anchor': 'middle' }, 'NOW'));
    s.append(svg('path', { class: 'pa', d: `M${(cx - 8).toFixed(1)} 32 L${cx.toFixed(1)} 42 L${(cx + 8).toFixed(1)} 32Z` }));
  } else if (view.mode === 'tomorrow') {
    s.append(svg('rect', { class: 'pill', x: g.x0 - 4, y: 0, width: 150, height: 32, rx: 16 }));
    s.append(svg('text', { class: 'pt', x: g.x0 + 71, y: 24, 'text-anchor': 'middle' }, 'TOMORROW'));
  }
  const labels = [[0, '6AM'], [3, '9AM'], [6, '12PM'], [9, '3PM'], [12, '6PM']];
  for (const [i, t] of labels) {
    if (i < BAR_COUNT) s.append(svg('text', { class: 'xl', x: (g.x0 + i * g.pitch + 14).toFixed(1), y: g.ly, 'text-anchor': 'middle' }, t));
  }
  return s;
}

export function renderWeather(root, S, now, o) {
  const w = S.data && S.data.weather;
  // Weather older than 3 hours is not shown as current.
  const d = w && weatherUsable(w, now) ? w.data : null;
  const big = q(root, '.big');
  if (!d) {
    big.textContent = '--°';
    q(root, '.ic').replaceChildren();
    q(root, '.cond').textContent = w ? 'Weather unavailable' : 'Loading…';
    const fe = q(root, '.feel');
    fe.textContent = '';
    fe.hidden = true;
    q(root, '.hi').textContent = '--';
    q(root, '.lo').textContent = '--';
    q(root, '.num').textContent = '';
    q(root, '.band').textContent = '';
    q(root, '.barbox').replaceChildren();
    for (const f of root.querySelectorAll('.fwd div')) f.textContent = '';
    setStale(root, null, now);
    return;
  }
  big.textContent = Math.round(d.temp) + '°';
  const c = describe(d.code, isDayAt(d, now));
  q(root, '.ic').replaceChildren(icon(c.icon));
  q(root, '.cond').textContent = c.text;
  const feel = feelPhrase({ t: d.temp, a: d.apparent, d: d.dew, w: d.wind });
  const feelEl = q(root, '.feel');
  feelEl.textContent = feel || '';
  feelEl.hidden = !feel;
  // As big as fits on one line: "Feels nice" is huge, "It’s extra nippy in the wind" a bit smaller.
  if (feel) fitWidth(feelEl, 76, 40);
  const today = todayEntry(d, now);
  q(root, '.hi').textContent = today ? Math.round(today.max) + '°' : '--';
  q(root, '.lo').textContent = today ? Math.round(today.min) + '°' : '--';
  const v = uvView(d, now);
  const fwd = root.querySelectorAll('.fwd div');
  if (!v) {
    q(root, '.num').textContent = '--';
    q(root, '.band').textContent = '';
    q(root, '.barbox').replaceChildren();
    fwd[0].textContent = 'No UV data';
    fwd[1].textContent = '';
  } else {
    q(root, '.num').textContent = String(v.uvNow);
    q(root, '.band').textContent = v.band.name;
    q(root, '.barbox').replaceChildren(bars(v, o));
    // Keep "until 3:50 PM" together when the line wraps.
    v.lines.forEach((t, i) => { fwd[i].textContent = t.replace(/(until|ended|at|to|up) (\d\S*) (?=[AP]M)/g, '$1\u00a0$2\u00a0'); });
  }
  setStale(root, w.updatedAt, now);
}

/* ---------------- Shopping ---------------- */
export function renderShopping(root, S, now, o) {
  const sh = S.data && S.data.shopping;
  const list = q(root, '.list');
  const head = q(root, '.head');
  const more = q(root, '.more');
  list.replaceChildren();
  list.classList.remove('empty');
  more.textContent = '';
  if (!sh) {
    head.textContent = '';
    list.classList.add('empty');
    list.append(el('div', 'msg', 'Loading…'));
    setStale(root, null, now);
    return;
  }
  if (sh.status === 'empty') {
    head.textContent = '';
    list.classList.add('empty');
    list.append(el('div', 'msg', 'No list yet'));
  } else if (sh.status !== 'ok') {
    head.textContent = '';
    list.classList.add('empty');
    list.append(el('div', 'msg', 'List unavailable'));
  } else if (sh.items.length === 0) {
    head.textContent = '0';
    list.classList.add('empty');
    list.append(el('div', 'msg', 'All done'));
  } else {
    head.textContent = String(sh.items.length);
    const f = shoppingFit(sh.items.length, o);
    if (f.more) more.textContent = '+' + f.more + ' more';
    for (const text of sh.items.slice(0, f.shown)) {
      const li = el('li');
      li.append(el('i', 'ring'));
      const { name, qty } = splitQty(text);
      const t = el('span', 'it ds-title');
      t.append(document.createTextNode(name));
      if (qty) {
        t.append(document.createTextNode(' '));
        t.append(el('span', 'q', qty));
      }
      li.append(t);
      list.append(li);
    }
    for (const t of list.querySelectorAll('.it')) {
      if (t.scrollWidth > t.clientWidth + 1) t.classList.add('long');
    }
  }
  setStale(root, S.lastOk, now);
}
