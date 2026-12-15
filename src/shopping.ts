// Shopping list: parse what the phone sends, store it, read it back.
export const MAX_ITEMS = 100;
export const MAX_ITEM_CHARS = 80;
export const MAX_BODY_BYTES = 64 * 1024;

export class ShoppingError extends Error {}

function clean(s: string): string {
  const flat = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(flat).slice(0, MAX_ITEM_CHARS).join('').trim();
}

export function normaliseItems(lines: string[]): string[] {
  return lines.map(clean).filter((s) => s.length > 0).slice(0, MAX_ITEMS);
}

/** JSON { items: string[] | string } or a plain text body, one item per line. */
export function parseShoppingBody(contentType: string, body: string): string[] {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (type === 'application/json') {
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      throw new ShoppingError('Body is not valid JSON');
    }
    if (typeof data !== 'object' || data === null || !('items' in data)) throw new ShoppingError('Expected { "items": [...] }');
    const items = (data as { items: unknown }).items;
    if (typeof items === 'string') return normaliseItems(items.split(/\r\n|\r|\n/));
    if (Array.isArray(items)) {
      if (!items.every((i) => typeof i === 'string')) throw new ShoppingError('Every item must be a string');
      return normaliseItems(items as string[]);
    }
    throw new ShoppingError('"items" must be an array or a string');
  }
  if (type === 'text/plain') return normaliseItems(body.split(/\r\n|\r|\n/));
  throw new ShoppingError('Content-Type must be application/json or text/plain');
}

export interface ShoppingData {
  items: string[];
  updatedAt: number;
}

const KEY = 'shopping:v1';

export async function loadShopping(kv: KVNamespace): Promise<ShoppingData | null> {
  const raw = await kv.get(KEY, 'json');
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as ShoppingData;
  if (!Array.isArray(d.items)) return null;
  return d;
}

/** Replace the list. Skips the KV write when nothing changed (saves the daily write budget). */
export async function saveShopping(kv: KVNamespace, items: string[], now: number): Promise<{ written: boolean }> {
  const old = await loadShopping(kv);
  if (old && old.items.length === items.length && old.items.every((v, i) => v === items[i])) return { written: false };
  await kv.put(KEY, JSON.stringify({ items, updatedAt: now } satisfies ShoppingData));
  return { written: true };
}
