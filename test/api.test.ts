import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env.js';
import { handleApi, missingSecrets } from '../src/worker.js';
import worker from '../src/worker.js';
import { loadShopping } from '../src/shopping.js';
import { CalendarCore } from '../src/calendar/store.js';
import { fakeCal, FakeStorage } from './helpers/do.js';
import { kv } from './helpers/kv.js';

const CTX = { waitUntil: () => {} } as unknown as ExecutionContext;

const DASH_KEY = 'k'.repeat(40);
const SESSION = 's'.repeat(40);
const TOKEN = 't'.repeat(30);
const ORIGIN = 'https://dash.test';

function mkEnv(extra: Partial<Env> = {}) {
  const store = kv();
  const cal = fakeCal(new CalendarCore(new FakeStorage(), undefined));
  const env = { DASH: store as unknown as KVNamespace, CAL: cal.ns, DASH_KEY, SESSION_SECRET: SESSION, SHOPPING_TOKEN: TOKEN, DEV_WEATHER_URL: 'http://127.0.0.1:1/none', ...extra } as Env;
  return { env, store };
}

const login = (key: string, origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify({ key }) });

async function cookieFor(env: Env): Promise<string> {
  const res = await handleApi(login(DASH_KEY), env);
  expect(res.status).toBe(200);
  const sc = res.headers.get('set-cookie') as string;
  return sc.split(';')[0] as string;
}

describe('login', () => {
  it('sets the cookie for the right key', async () => {
    const { env } = mkEnv();
    const res = await handleApi(login(DASH_KEY), env);
    expect(res.status).toBe(200);
    const sc = res.headers.get('set-cookie') as string;
    expect(sc).toMatch(/^__Host-dash=v1\.\d+\./);
    expect(sc).toMatch(/HttpOnly/);
    expect(sc).toMatch(/Secure/);
    expect(sc).toMatch(/SameSite=Strict/);
    expect(sc).toMatch(/Path=\//);
    expect(sc).not.toMatch(/Domain=/);
  });
  it('refuses the wrong key, wrong origin, missing origin, bad body, big body', async () => {
    const { env } = mkEnv();
    expect((await handleApi(login('nope'), env)).status).toBe(401);
    expect((await handleApi(login(DASH_KEY, 'https://evil.test'), env)).status).toBe(403);
    expect((await handleApi(login(DASH_KEY, null), env)).status).toBe(403);
    const bad = new Request(`${ORIGIN}/api/login`, { method: 'POST', headers: { origin: ORIGIN }, body: 'not json' });
    expect((await handleApi(bad, env)).status).toBe(400);
    const big = new Request(`${ORIGIN}/api/login`, { method: 'POST', headers: { origin: ORIGIN }, body: 'x'.repeat(5000) });
    expect((await handleApi(big, env)).status).toBe(413);
  });
  it('fails closed when a secret is missing or too short', async () => {
    const { env } = mkEnv({ DASH_KEY: undefined });
    const res = await handleApi(login(DASH_KEY), env);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('DASH_KEY');
    expect(missingSecrets(mkEnv({ SESSION_SECRET: 'short' }).env, ['SESSION_SECRET'])).toEqual(['SESSION_SECRET']);
    const { env: e2 } = mkEnv({ SESSION_SECRET: undefined });
    expect((await handleApi(new Request(`${ORIGIN}/api/data`), e2)).status).toBe(500);
    const { env: e3 } = mkEnv({ SHOPPING_TOKEN: undefined });
    const r3 = await handleApi(new Request(`${ORIGIN}/api/shopping`, { method: 'POST', headers: { authorization: 'Bearer anything' }, body: 'x' }), e3);
    expect(r3.status).toBe(500);
  });
  it('local dev flag gives a plain cookie, production never does', async () => {
    const { env } = mkEnv({ DEV_INSECURE_COOKIE: '1' });
    const local = new Request('http://localhost:8787/api/login', { method: 'POST', headers: { origin: 'http://localhost:8787' }, body: JSON.stringify({ key: DASH_KEY }) });
    const sc = (await handleApi(local, env)).headers.get('set-cookie') as string;
    expect(sc).toMatch(/^dash=/);
    expect(sc).not.toMatch(/Secure/);
  });
  it('ignores every DEV_* setting unless the host is localhost or 127.0.0.1', async () => {
    const { env } = mkEnv({ DEV_INSECURE_COOKIE: '1' });
    const sc = (await handleApi(login(DASH_KEY), env)).headers.get('set-cookie') as string;
    expect(sc).toMatch(/^__Host-dash=/);
    expect(sc).toMatch(/Secure/);
    for (const host of ['localhost.evil.test', '127.0.0.1.evil.test', '10.0.0.5']) {
      const r = new Request(`https://${host}/api/login`, { method: 'POST', headers: { origin: `https://${host}` }, body: JSON.stringify({ key: DASH_KEY }) });
      expect(((await handleApi(r, env)).headers.get('set-cookie') as string).startsWith('__Host-dash=')).toBe(true);
    }
  });
  it('passes the dev decision to the calendar store from the host only', async () => {
    const cal = fakeCal(new CalendarCore(new FakeStorage(), undefined));
    const { env } = mkEnv({ CAL: cal.ns, DEV_INSECURE_COOKIE: '1' });
    const lc = await handleApi(new Request('http://localhost:8787/api/login', { method: 'POST', headers: { origin: 'http://localhost:8787' }, body: JSON.stringify({ key: DASH_KEY }) }), env);
    const c = (lc.headers.get('set-cookie') as string).split(';')[0] as string;
    await handleApi(new Request('http://localhost:8787/api/data', { headers: { cookie: c } }), env);
    const prod = await cookieFor(env);
    await handleApi(new Request(`${ORIGIN}/api/data`, { headers: { cookie: prod } }), env);
    expect(cal.calls).toEqual([true, false]);
  });
  it('fails closed when two secrets are the same, or one is blank after trimming', async () => {
    const same = mkEnv({ SHOPPING_TOKEN: DASH_KEY }).env;
    expect((await handleApi(login(DASH_KEY), same)).status).toBe(500);
    expect((await handleApi(new Request(`${ORIGIN}/api/shopping`, { method: 'POST', headers: { authorization: `Bearer ${DASH_KEY}` }, body: 'x' }), same)).status).toBe(500);
    const padded = mkEnv({ SESSION_SECRET: '  ' + DASH_KEY + '\n' }).env;
    expect((await handleApi(login(DASH_KEY), padded)).status).toBe(500);
    const blank = mkEnv({ SESSION_SECRET: ' '.repeat(40) }).env;
    expect((await handleApi(login(DASH_KEY), blank)).status).toBe(500);
  });
  it('a slow source gets its fallback and does not hold up the others', async () => {
    const { timed } = await import('../src/worker.js');
    const t0 = Date.now();
    expect(await timed(new Promise<string>(() => {}), 30, 'fallback')).toBe('fallback');
    expect(await timed(Promise.reject(new Error('boom')), 30, 'fb')).toBe('fb');
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('/api/data', () => {
  it('needs a cookie', async () => {
    const { env } = mkEnv();
    expect((await handleApi(new Request(`${ORIGIN}/api/data`), env)).status).toBe(401);
    expect((await handleApi(new Request(`${ORIGIN}/api/data`, { headers: { cookie: '__Host-dash=v1.9999999999.AAAA' } }), env)).status).toBe(401);
  });
  it('is not readable with the shopping token', async () => {
    const { env } = mkEnv();
    const res = await handleApi(new Request(`${ORIGIN}/api/data`, { headers: { authorization: `Bearer ${TOKEN}` } }), env);
    expect(res.status).toBe(401);
  });
  it('gives each section its own status; one failing source does not blank the others', async () => {
    const { env } = mkEnv();
    const c = await cookieFor(env);
    // localhost host: DEV_WEATHER_URL (a dead port) is honoured, so no real network call is made.
    const res = await handleApi(new Request('http://localhost:8787/api/data', { headers: { cookie: c } }), env);
    expect(res.status).toBe(200);
    const d = (await res.json()) as any;
    expect(d.weather.status).toBe('error');
    expect(d.calendar.status).toBe('not_connected');
    expect(d.shopping).toEqual({ status: 'empty', updatedAt: null, items: [] });
    expect(typeof d.generatedAt).toBe('number');
  });
});

describe('/api/shopping', () => {
  const post = (body: string, type: string, auth: string | null = `Bearer ${TOKEN}`) =>
    new Request(`${ORIGIN}/api/shopping`, { method: 'POST', headers: { 'content-type': type, ...(auth ? { authorization: auth } : {}) }, body });

  it('needs the token', async () => {
    const { env } = mkEnv();
    expect((await handleApi(post('milk', 'text/plain', null), env)).status).toBe(401);
    expect((await handleApi(post('milk', 'text/plain', 'Bearer wrong'), env)).status).toBe(401);
    expect((await handleApi(post('milk', 'text/plain', `Basic ${TOKEN}`), env)).status).toBe(401);
  });
  it('a login cookie cannot write', async () => {
    const { env } = mkEnv();
    const c = await cookieFor(env);
    const req = new Request(`${ORIGIN}/api/shopping`, { method: 'POST', headers: { cookie: c, 'content-type': 'text/plain' }, body: 'milk' });
    expect((await handleApi(req, env)).status).toBe(401);
  });
  it('accepts json array, json string and text', async () => {
    const { env, store } = mkEnv();
    expect((await handleApi(post(JSON.stringify({ items: [' Milk ', '', 'Eggs'] }), 'application/json'), env)).status).toBe(200);
    expect((await loadShopping(store as unknown as KVNamespace))?.items).toEqual(['Milk', 'Eggs']);
    await handleApi(post(JSON.stringify({ items: 'Tea\n\nCoffee\r\nSugar' }), 'application/json; charset=utf-8'), env);
    expect((await loadShopping(store as unknown as KVNamespace))?.items).toEqual(['Tea', 'Coffee', 'Sugar']);
    await handleApi(post('Bread\nButter\n', 'text/plain'), env);
    expect((await loadShopping(store as unknown as KVNamespace))?.items).toEqual(['Bread', 'Butter']);
  });
  it('an empty list is valid and replaces the old one', async () => {
    const { env, store } = mkEnv();
    await handleApi(post('a\nb', 'text/plain'), env);
    const r = await handleApi(post(JSON.stringify({ items: [] }), 'application/json'), env);
    expect(r.status).toBe(200);
    expect((await loadShopping(store as unknown as KVNamespace))?.items).toEqual([]);
    const c = await cookieFor(env);
    const d = (await (await handleApi(new Request(`${ORIGIN}/api/data`, { headers: { cookie: c } }), env)).json()) as any;
    expect(d.shopping.status).toBe('ok');
    expect(d.shopping.items).toEqual([]);
  });
  it('limits items, length and body size; rejects junk', async () => {
    const { env, store } = mkEnv();
    const many = Array.from({ length: 150 }, (_, i) => 'item ' + i + 'x'.repeat(100));
    await handleApi(post(JSON.stringify({ items: many }), 'application/json'), env);
    const saved = (await loadShopping(store as unknown as KVNamespace))!.items;
    expect(saved).toHaveLength(100);
    expect(saved.every((s) => Array.from(s).length <= 80)).toBe(true);
    expect((await handleApi(post('x'.repeat(70000), 'text/plain'), env)).status).toBe(413);
    expect((await handleApi(post('{bad', 'application/json'), env)).status).toBe(400);
    expect((await handleApi(post(JSON.stringify({ items: [1] }), 'application/json'), env)).status).toBe(400);
    expect((await handleApi(post('x', 'application/xml'), env)).status).toBe(415);
  });
  it('skips the KV write when the list did not change', async () => {
    const { env, store } = mkEnv();
    await handleApi(post('a\nb', 'text/plain'), env);
    const before = store.puts;
    const r = (await (await handleApi(post('a\nb', 'text/plain'), env)).json()) as any;
    expect(r.written).toBe(false);
    expect(store.puts).toBe(before);
  });
});

describe('routing and headers', () => {
  it('unknown API path is 404 and every API reply has the security headers', async () => {
    const { env } = mkEnv();
    const res = await worker.fetch(new Request(`${ORIGIN}/api/nothing`), env, CTX);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('strict-transport-security')).toMatch(/max-age=\d+/);
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
  });
  it('wrong method is 405', async () => {
    const { env } = mkEnv();
    expect((await handleApi(new Request(`${ORIGIN}/api/data`, { method: 'POST' }), env)).status).toBe(405);
    expect((await handleApi(new Request(`${ORIGIN}/api/shopping`), env)).status).toBe(405);
  });
});
