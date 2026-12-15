// Picks the "how it feels" words from the table in feel-table.js. Pure function.
import { FEEL_RULES } from './feel-table.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {{t:number,a:number,d:number,w:number}} v T, A, D, W (see feel-table.js)
 * @param {readonly object[]} [rules]
 * @returns {string|null} the phrase, or null when any value is missing (never guess)
 */
export function feelPhrase(v, rules = FEEL_RULES) {
  if (!v || !num(v.t) || !num(v.a) || !num(v.d) || !num(v.w)) return null;
  for (const r of rules) {
    if (r.tMin !== undefined && !(v.t >= r.tMin)) continue;
    if (r.tMax !== undefined && !(v.t < r.tMax)) continue;
    if (r.aMin !== undefined && !(v.a >= r.aMin)) continue;
    if (r.aMax !== undefined && !(v.a < r.aMax)) continue;
    if (r.dMin !== undefined && !(v.d >= r.dMin)) continue;
    if (r.dMax !== undefined && !(v.d < r.dMax)) continue;
    if (r.wMin !== undefined && !(v.w >= r.wMin)) continue;
    if (r.wMax !== undefined && !(v.w < r.wMax)) continue;
    return r.text;
  }
  return null;
}
