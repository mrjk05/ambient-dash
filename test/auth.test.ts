import { describe, expect, it } from 'vitest';
import { checkRequest, COOKIE_LIFE_S, originOk, safeEqual, signSession, verifySession } from '../src/auth.js';
import type { Env } from '../src/env.js';

const SECRET = 'test-session-secret-aaaaaaaaaaaaaaaaaaaaaaaa';
const NOW = 1_800_000_000;
const env = { SESSION_SECRET: SECRET } as unknown as Env;

describe('session cookie', () => {
  it('accepts a good cookie', async () => {
    const v = await signSession(SECRET, NOW + 1000);
    expect(v.startsWith('v1.')).toBe(true);
    expect(await verifySession(SECRET, v, NOW)).toEqual({ ok: true, expiresAtS: NOW + 1000 });
  });
  it('rejects a missing cookie', async () => {
    expect((await verifySession(SECRET, null, NOW)).ok).toBe(false);
    expect((await verifySession(SECRET, '', NOW)).ok).toBe(false);
  });
  it('rejects an expired cookie', async () => {
    const v = await signSession(SECRET, NOW - 1);
    expect((await verifySession(SECRET, v, NOW)).ok).toBe(false);
  });
  it('rejects a tampered expiry', async () => {
    const v = await signSession(SECRET, NOW + 10);
    const parts = v.split('.');
    parts[1] = String(NOW + 99999999);
    expect((await verifySession(SECRET, parts.join('.'), NOW)).ok).toBe(false);
  });
  it('rejects a tampered signature, wrong version, wrong secret, junk', async () => {
    const v = await signSession(SECRET, NOW + 10);
    expect((await verifySession(SECRET, v.slice(0, -2) + 'AA', NOW)).ok).toBe(false);
    expect((await verifySession(SECRET, v.replace('v1.', 'v2.'), NOW)).ok).toBe(false);
    expect((await verifySession('another-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbb', v, NOW)).ok).toBe(false);
    for (const junk of ['abc', 'v1.1.2.3', 'v1.x.y', 'v1.123.%%%']) expect((await verifySession(SECRET, junk, NOW)).ok).toBe(false);
  });
  it('renews when under half its life is left', async () => {
    const old = await signSession(SECRET, NOW + COOKIE_LIFE_S / 2 - 100);
    const req = new Request('https://x.test/api/data', { headers: { cookie: `__Host-dash=${old}` } });
    const r = await checkRequest(req, env, NOW);
    expect(r.ok).toBe(true);
    expect(r.renew).toContain('__Host-dash=v1.');
    expect(r.renew).toContain('HttpOnly');
    expect(r.renew).toContain('Secure');
    expect(r.renew).toContain('SameSite=Strict');
    expect(r.renew).toContain('Path=/');
  });
  it('does not renew a fresh cookie', async () => {
    const fresh = await signSession(SECRET, NOW + COOKIE_LIFE_S - 100);
    const req = new Request('https://x.test/api/data', { headers: { cookie: `a=b; __Host-dash=${fresh}` } });
    const r = await checkRequest(req, env, NOW);
    expect(r).toEqual({ ok: true });
  });
});

describe('safeEqual and origin', () => {
  it('compares strings', async () => {
    expect(await safeEqual('abc', 'abc')).toBe(true);
    expect(await safeEqual('abc', 'abd')).toBe(false);
    expect(await safeEqual('abc', 'abcd')).toBe(false);
    expect(await safeEqual('', 'x')).toBe(false);
  });
  it('checks Origin', () => {
    const mk = (origin?: string) => new Request('https://dash.test/api/login', { method: 'POST', headers: origin ? { origin } : {} });
    expect(originOk(mk('https://dash.test'))).toBe(true);
    expect(originOk(mk('https://evil.test'))).toBe(false);
    expect(originOk(mk())).toBe(false);
  });
});
