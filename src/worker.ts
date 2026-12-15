import { checkBearer, checkRequest, originOk, safeEqual, sessionCookie, signSession, COOKIE_LIFE_S } from './auth.js';
import type { CalendarSection } from './calendar/store.js';
import { MIN_SECRET_LENGTH, MIN_TOKEN_LENGTH, type Env } from './env.js';
import { BodyTooLarge, json, readText, withSecurity } from './security.js';
import { loadShopping, MAX_BODY_BYTES, parseShoppingBody, saveShopping, ShoppingError } from './shopping.js';
import { applySettings } from './settings.js';
import { getWeather } from './weather.js';

type Secret = 'DASH_KEY' | 'SESSION_SECRET' | 'SHOPPING_TOKEN';
const SECRETS: Secret[] = ['DASH_KEY', 'SESSION_SECRET', 'SHOPPING_TOKEN'];

/** All DEV_* settings are honoured only for these hosts. */
export function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

/** Secrets are used trimmed, so a pasted newline cannot sneak in. */
export function withTrimmed(env: Env): Env {
  const own: PropertyDescriptorMap = {};
  for (const n of SECRETS) {
    const v = env[n];
    if (typeof v === 'string') own[n] = { value: v.trim(), enumerable: true };
  }
  return Object.create(env, own) as Env;
}

/** Names of required secrets that are missing, blank or too short. Empty = ready. */
export function missingSecrets(env: Env, need: Secret[]): Secret[] {
  return need.filter((n) => {
    const v = env[n];
    const min = n === 'SHOPPING_TOKEN' ? MIN_TOKEN_LENGTH : MIN_SECRET_LENGTH;
    return typeof v !== 'string' || v.trim().length < min;
  });
}

/** True when any two of the three secrets are the same value (after trimming). */
export function secretsClash(env: Env): boolean {
  const seen = new Set<string>();
  for (const n of SECRETS) {
    const v = env[n];
    if (typeof v !== 'string') continue;
    const t = v.trim();
    if (t === '') continue;
    if (seen.has(t)) return true;
    seen.add(t);
  }
  return false;
}

function notConfigured(missing: Secret[], clash = false): Response {
  // Names go to the owner's logs. The caller only learns that setup is not finished.
  console.error(clash ? 'Not set up: two secrets are the same value' : 'Not set up. Missing or too short secrets: ' + missing.join(', '));
  return json({ error: 'server_not_configured', message: 'The server is not set up yet: a required secret is missing or wrong.' }, 500);
}

const unauthorized = (): Response => json({ error: 'unauthorized' }, 401);

/** Give a section a short time. A slow source gets its fallback and never holds up the others. */
export async function timed<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([p.catch(() => fallback), slow]);
  } finally {
    clearTimeout(timer);
  }
}

async function getCalendar(env: Env, dev: boolean): Promise<CalendarSection> {
  const stub = env.CAL.get(env.CAL.idFromName('main'));
  const res = await stub.fetch('https://calendar.internal/read', { method: 'POST', body: JSON.stringify({ dev }) });
  return (await res.json()) as CalendarSection;
}

export const TIMEOUTS = { weather: 4000, calendar: 2500, shopping: 1500 };

export async function handleApi(request: Request, rawEnv: Env, now = Date.now(), ctx?: ExecutionContext): Promise<Response> {
  const env = withTrimmed(rawEnv);
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const dev = url.protocol === 'http:' && isLocalHost(url.hostname);

  if (path === '/api/login') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    const missing = missingSecrets(env, ['DASH_KEY', 'SESSION_SECRET']);
    if (missing.length) return notConfigured(missing);
    if (secretsClash(env)) return notConfigured([], true);
    if (!originOk(request)) return json({ error: 'forbidden_origin' }, 403);
    let body: string;
    try {
      body = await readText(request, 1024);
    } catch (e) {
      if (e instanceof BodyTooLarge) return json({ error: 'too_large' }, 413);
      throw e;
    }
    let key: unknown;
    try {
      key = (JSON.parse(body) as { key?: unknown }).key;
    } catch {
      return json({ error: 'bad_request' }, 400);
    }
    if (typeof key !== 'string' || key.length === 0 || key.length > 256) return json({ error: 'bad_request' }, 400);
    if (!(await safeEqual(key.trim(), env.DASH_KEY as string))) return unauthorized();
    const nowS = Math.floor(now / 1000);
    const cookie = sessionCookie(env, await signSession(env.SESSION_SECRET as string, nowS + COOKIE_LIFE_S), dev);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie });
  }

  if (path === '/api/data') {
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
    const missing = missingSecrets(env, ['SESSION_SECRET']);
    if (missing.length) return notConfigured(missing);
    if (secretsClash(env)) return notConfigured([], true);
    const auth = await checkRequest(request, env, Math.floor(now / 1000), dev);
    if (!auth.ok) return unauthorized();
    const { timeZone } = applySettings(env);
    const [weather, calendar, shopping] = await Promise.all([
      timed(getWeather(env, now, { dev, ctx }), TIMEOUTS.weather, { status: 'error' as const, updatedAt: null }),
      timed(getCalendar(env, dev), TIMEOUTS.calendar, { status: 'error', updatedAt: null } as CalendarSection),
      timed(loadShopping(env.DASH), TIMEOUTS.shopping, undefined),
    ]);
    const shop =
      shopping === undefined
        ? { status: 'error', updatedAt: null }
        : shopping
          ? { status: 'ok', updatedAt: shopping.updatedAt, items: shopping.items }
          : { status: 'empty', updatedAt: null, items: [] };
    const headers: Record<string, string> = {};
    if (auth.renew) headers['Set-Cookie'] = auth.renew;
    return json({ generatedAt: now, timeZone, weather, calendar, shopping: shop }, 200, headers);
  }

  if (path === '/api/shopping') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    const missing = missingSecrets(env, ['SHOPPING_TOKEN']);
    if (missing.length) return notConfigured(missing);
    if (secretsClash(env)) return notConfigured([], true);
    if (!(await checkBearer(request, env.SHOPPING_TOKEN as string))) return unauthorized();
    let body: string;
    try {
      body = await readText(request, MAX_BODY_BYTES);
    } catch (e) {
      if (e instanceof BodyTooLarge) return json({ error: 'too_large' }, 413);
      throw e;
    }
    let items: string[];
    try {
      items = parseShoppingBody(request.headers.get('content-type') ?? '', body);
    } catch (e) {
      if (e instanceof ShoppingError) return json({ error: 'bad_request', message: e.message }, e.message.startsWith('Content-Type') ? 415 : 400);
      throw e;
    }
    const { written } = await saveShopping(env.DASH, items, now);
    return json({ ok: true, count: items.length, written });
  }

  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/')) {
      // Static files are served by the assets layer (headers come from public/_headers).
      return withSecurity(new Response('Not found', { status: 404 }), false);
    }
    try {
      return withSecurity(await handleApi(request, env, Date.now(), ctx), true);
    } catch {
      console.error('request failed');
      return withSecurity(json({ error: 'server_error' }, 500), true);
    }
  },
} satisfies ExportedHandler<Env>;
