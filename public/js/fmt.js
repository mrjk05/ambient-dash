// Small text helpers shared by the browser and the tests.

/** "2h", "3 min", "1d" style age for the small "Updated 2h ago" note. */
export function ageText(ms) {
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return mins + ' min';
  const h = Math.floor(mins / 60);
  if (h < 48) return h + 'h';
  return Math.floor(h / 24) + 'd';
}

/** Shopping items: how many to show on the page and what is left over. */
export function shoppingFit(total, orientation) {
  const fit = orientation === 'port' ? 9 : 10;
  return { shown: Math.min(total, fit), more: Math.max(0, total - fit) };
}

/** Split a trailing quantity like "Avocados x3" or "Avocados ×3". */
export function splitQty(text) {
  const m = /^(.*?)\s*[x×]\s*(\d{1,3})$/i.exec(text);
  if (m && m[1]) return { name: m[1], qty: '×' + m[2] };
  return { name: text, qty: '' };
}
