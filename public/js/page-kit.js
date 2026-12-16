// Small helpers for drawing pages, and the code that puts the page list on screen. See docs/PAGES.md.

import { KIND_NAMES } from './select.js';

export const DEFAULT_SECONDS = 20;

const SVGNS = 'http://www.w3.org/2000/svg';

/** Make an element. Text always goes in as text, never as HTML. */
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
export function svg(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  if (text !== undefined) e.textContent = text;
  return e;
}
/**
 * The calendar's icon, one colour (currentColor), three clear shapes: Work = solid disc,
 * Family = ring with a dot, Personal = ring with three stripes. Size comes from CSS (.ki).
 * @param {string} kind 'kad' | 'fam' | 'per'
 * @param {string} [name] the words for screen readers (default: Work / Family / Personal)
 */
export function kindIcon(kind, name) {
  const label = name || KIND_NAMES[kind] || '';
  const s = svg('svg', { class: 'ki ' + kind, viewBox: '0 0 24 24', role: 'img', 'aria-label': label, focusable: 'false' });
  s.append(svg('title', {}, label));
  if (kind === 'fam') {
    s.append(svg('circle', { cx: 12, cy: 12, r: 10.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 3 }));
    s.append(svg('circle', { cx: 12, cy: 12, r: 4.2, fill: 'currentColor' }));
  } else if (kind === 'per') {
    // A disc cut into three bold stripes. No ring, so it never looks like the ring-and-dot when tiny.
    s.append(svg('path', { fill: 'currentColor', d: 'M1.09 7A12 12 0 0 1 22.91 7ZM.22 9.7H23.78A12 12 0 0 1 23.78 14.3H.22A12 12 0 0 1 .22 9.7ZM1.09 17A12 12 0 0 0 22.91 17Z' }));
  } else {
    s.append(svg('circle', { cx: 12, cy: 12, r: 12, fill: 'currentColor' }));
  }
  return s;
}

/** Find one element inside a page. */
export const q = (root, sel) => root.querySelector(sel);

/** Shrink the text until it fits `limit` px tall (then clamp lines as a last resort). */
export function fit(inner, limit, max, min) {
  let s = max;
  inner.style.display = '';
  inner.style.webkitLineClamp = '';
  inner.style.fontSize = s + 'px';
  while (inner.offsetHeight > limit + 1 && s > min) {
    s -= 2;
    inner.style.fontSize = s + 'px';
  }
  if (inner.offsetHeight > limit + 1) {
    const lh = inner.offsetHeight / Math.max(1, Math.round(inner.offsetHeight / (s * 1.05)));
    const lines = Math.max(1, Math.floor(limit / lh));
    inner.style.display = '-webkit-box';
    inner.style.webkitBoxOrient = 'vertical';
    inner.style.webkitLineClamp = String(lines);
    inner.style.overflow = 'hidden';
  }
}

/** Shrink the text until it fits in `lines` lines (then cut it with an ellipsis as a last resort). */
export function fitLines(inner, lines, max, min) {
  let s = max;
  inner.style.display = '';
  inner.style.webkitLineClamp = '';
  inner.style.overflow = '';
  inner.style.fontSize = s + 'px';
  const lh = () => parseFloat(getComputedStyle(inner).lineHeight) || s * 1.05;
  while (inner.offsetHeight > lh() * lines + 2 && s > min) {
    s -= 2;
    inner.style.fontSize = s + 'px';
  }
  if (inner.offsetHeight > lh() * lines + 2) {
    inner.style.display = '-webkit-box';
    inner.style.webkitBoxOrient = 'vertical';
    inner.style.webkitLineClamp = String(lines);
    inner.style.overflow = 'hidden';
  }
}

/**
 * Which page to show when going from page `from` one step at a time in direction `dir` (1 or -1).
 * Pages whose optional show(S, now) says false are skipped. A show() that throws counts as shown.
 * If every page is hidden, the first page is shown.
 * @param {{show?:Function}[]} list
 */
export function pickShown(list, from, dir, S, now) {
  const n = list.length;
  for (let k = 0; k < n; k++) {
    const i = (((from + k * dir) % n) + n) % n;
    const p = list[i];
    let shown = true;
    try {
      if (p.show) shown = !!p.show(S, now);
    } catch (e) {
      shown = true;
    }
    if (shown) return i;
  }
  return 0;
}

/** Shrink a one-line headline until it fits its box. */
export function fitWidth(el, max, min) {
  let s = max;
  el.style.fontSize = s + 'px';
  while (el.scrollWidth > el.clientWidth + 1 && s > min) {
    s -= 4;
    el.style.fontSize = s + 'px';
  }
}

/**
 * Turn the page list into live pages.
 * A page whose <section id="p-ID"> is already in index.html uses it. Any other page gets a fresh empty
 * section, and its mount() runs once to fill it. Sections that are not in the list are removed.
 * @param {{id:string,draw:Function,mount?:Function,show?:Function,seconds?:number}[]} list
 * @param {HTMLElement} frame
 */
export function buildPages(list, frame) {
  const out = [];
  for (const p of list) {
    let root = document.getElementById('p-' + p.id);
    if (!root) {
      root = el('section', 'design page');
      root.id = 'p-' + p.id;
      frame.append(root);
      try {
        if (p.mount) p.mount(root);
      } catch (e) {
        console.error('page could not start:', p.id, e && e.name);
      }
    }
    out.push({ el: root, draw: p.draw, show: p.show, seconds: p.seconds > 0 ? p.seconds : DEFAULT_SECONDS });
  }
  const keep = new Set(out.map((p) => p.el));
  for (const s of [...frame.querySelectorAll('.design')]) if (!keep.has(s)) s.remove();
  return out;
}
