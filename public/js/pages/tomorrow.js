// The Tomorrow page: the expected high, how it will feel at that time, and the UV chart. Nothing else.
// It is skipped when there is no fresh forecast for tomorrow.
import { el, fitWidth, q } from '../page-kit.js';
import { bars, setStale } from '../render.js';
import { feelPhrase } from '../feel.js';
import { tomorrowView, weatherUsable } from '../weather-calc.js';

const view = (S, now) => {
  const w = S && S.data && S.data.weather;
  return weatherUsable(w, now) ? tomorrowView(w.data, now) : null;
};

export const tomorrow = {
  id: 'tomorrow',

  show(S, now) {
    return !!view(S, now);
  },

  mount(root) {
    root.classList.add('tw');
    const line = el('div', 'tw-line');
    line.append(el('b', 'tw-high'), el('small', '', 'Expected high'), el('div', 'tw-feel'));
    const uv = el('div', 'tw-uv ds-block');
    const rd = el('div', 'tw-rd');
    rd.append(el('div', 'ds-label', 'UV peak'), el('div', 'tw-num'), el('div', 'tw-band'));
    uv.append(rd, el('div', 'tw-bars'));
    root.append(el('div', 'ds-head tw-word', 'Tomorrow'), line, uv, el('div', 'stale'));
  },

  draw(root, S, now, orient) {
    const v = view(S, now);
    const land = orient === 'land';
    fitWidth(q(root, '.tw-word'), 230, 90);
    q(root, '.tw-high').textContent = v ? Math.round(v.high) + '°' : '--°';
    const feel = v && feelPhrase(v.feel);
    const feelEl = q(root, '.tw-feel');
    feelEl.textContent = feel || '';
    feelEl.hidden = !feel;
    if (feel) fitWidth(feelEl, land ? 90 : 96, 40);
    const uv = v && v.uv;
    q(root, '.tw-uv').hidden = !uv;
    if (uv) {
      q(root, '.tw-num').textContent = String(uv.peak);
      q(root, '.tw-band').textContent = uv.band.name;
      q(root, '.tw-bars').replaceChildren(bars(uv, orient));
    }
    setStale(root, v ? S.data.weather.updatedAt : null, now);
  },
};
