// The Countdown page: days until the events in your calendar that have an hourglass (⏳ or ⌛) in the title.
// The server sends them in S.data.calendar.countdown. The page is skipped when there are none.
import { el, fitLines, kindIcon, q } from '../page-kit.js';
import { countdownView, kindNames } from '../select.js';

const list = (S, now) => countdownView(S && S.data && S.data.calendar && S.data.calendar.countdown, now);

/** "Today" for 0, else the number. */
const numText = (v) => (v.days === 0 ? 'Today' : String(v.days));

function when(v, names, long) {
  const d = el('div', 'cd-when');
  const ico = el('span', 'ico');
  ico.append(kindIcon(v.kind, names[v.kind]));
  d.append(ico, el('span', 'cd-date', long ? v.long : v.short));
  return d;
}

export const countdown = {
  id: 'countdown',

  show(S, now) {
    return list(S, now).length > 0;
  },

  mount(root) {
    root.classList.add('cd');
    const one = el('div', 'cd-one ds-hero');
    const top = el('div', 'cd-top');
    const title = el('div', 'cd-title ds-title');
    title.append(el('span', 'fit'));
    top.append(title, el('div', 'cd-when'));
    const nn = el('div', 'cd-nn');
    nn.append(el('span', 'ds-head cd-num'), el('span', 'cd-u'));
    const n = el('div', 'cd-n');
    n.append(nn);
    one.append(top, n);
    root.append(one, el('div', 'cd-row'));
  },

  draw(root, S, now, orient) {
    const v = list(S, now);
    const [h, ...rest] = v;
    const one = q(root, '.cd-one');
    one.hidden = !h;
    one.classList.toggle('today', !!h && h.days === 0);
    if (!h) {
      q(root, '.cd-row').replaceChildren();
      return;
    }
    const names = kindNames(S.data.calendar.calendars);
    const land = orient === 'land';
    const fit = q(root, '.cd-title .fit');
    fit.textContent = h.title;
    q(root, '.cd-top .cd-when').replaceWith(when(h, names, true));
    // Small blocks first: the big number takes what is left.
    const row = q(root, '.cd-row');
    row.replaceChildren();
    for (const e of rest.slice(0, 2)) {
      const b = el('div', 'cd-sm ds-block');
      const t = el('div', 'cd-t');
      const ti = el('div', 'cd-title ds-title');
      ti.append(el('span', 'fit', e.title));
      t.append(ti, when(e, names, false));
      b.append(t, el('div', 'ds-head cd-num' + (e.days === 0 ? ' word' : e.days > 99 ? ' tri' : ''), numText(e)));
      row.append(b);
    }
    row.hidden = rest.length === 0;
    // One block has the whole height beside the clock. Two share it, so they get smaller letters.
    const solo = rest.length === 1;
    row.classList.toggle('solo', solo);
    const small = [...row.querySelectorAll('.cd-title .fit')];
    const oneLine = (f) => {
      fitLines(f, 1, 26, 22);
      return !f.style.webkitLineClamp;
    };
    // Portrait: the dates show when both titles fit on one line. Else the titles get two lines.
    row.classList.toggle('dated', !land && !solo && small.map(oneLine).every(Boolean));
    for (const f of small) {
      if (solo) fitLines(f, 2, land ? 42 : 32, 22);
      else if (land) fitLines(f, 1, 32, 20);
      else if (!row.classList.contains('dated')) fitLines(f, 2, 26, 20);
    }
    fitLines(fit, 2, land ? 76 : 72, 34);
    const num = q(root, '.cd-num');
    const unit = q(root, '.cd-u');
    num.textContent = numText(h);
    unit.textContent = h.days === 0 ? '' : h.days === 1 ? 'day' : 'days';
    const box = q(root, '.cd-n');
    const nn = q(root, '.cd-nn');
    let s = land ? 360 : 400;
    num.style.fontSize = s + 'px';
    while ((nn.scrollWidth > box.clientWidth - 12 || nn.offsetHeight > box.clientHeight) && s > 70) {
      s -= 6;
      num.style.fontSize = s + 'px';
    }
  },
};
