// Login, cookies and token checks. Web Crypto only.
import type { Env } from './env.js';

export const COOKIE_NAME = '__Host-dash';
export const DEV_COOKIE_NAME = 'dash';
export const COOKIE_LIFE_S = 365 * 24 * 3600;
const VERSION = 'v1';

const enc = new TextEncoder();

async function sha256(s: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** Constant-time string compare: hash both sides, then compare the digests. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([sha256(a), sha256(b)]);
  const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual?: (a: BufferSource, b: BufferSource) => boolean };
  if (typeof subtle.timingSafeEqual === 'function') return subtle.timingSafeEqual(da, db);
  // Node (tests): both are 32 bytes, so a full-length XOR loop does not leak where they differ.
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= (da[i] as number) ^ (db[i] as number);
  return diff === 0;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  try {
    const bin = atob(pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string, usage: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

/** Cookie value: v1.<expiry seconds>.<HMAC-SHA-256 of "v1.<expiry>"> */
export async function signSession(secret: string, expiresAtS: number): Promise<string> {
  const body = `${VERSION}.${expiresAtS}`;
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(body)));
  return `${body}.${b64url(mac)}`;
}

export type SessionCheck = { ok: false } | { ok: true; expiresAtS: number };

export async function verifySession(secret: string, value: string | null | undefined, nowS: number): Promise<SessionCheck> {
  if (!value) return { ok: false };
  const parts = value.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return { ok: false };
  const [, expStr, macStr] = parts as [string, string, string];
  if (!/^\d{1,12}$/.test(expStr)) return { ok: false };
  const mac = b64urlDecode(macStr);
  if (!mac) return { ok: false };
  const good = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), mac, enc.encode(`${VERSION}.${expStr}`));
  if (!good) return { ok: false };
  const exp = Number(expStr);
  if (exp <= nowS) return { ok: false };
  return { ok: true, expiresAtS: exp };
}

/** `dev` is true only when the request host is localhost (decided by the Worker). */
export function cookieName(env: Env, dev = false): string {
  return dev && env.DEV_INSECURE_COOKIE === '1' ? DEV_COOKIE_NAME : COOKIE_NAME;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookie(env: Env, value: string, devHost = false): string {
  const dev = devHost && env.DEV_INSECURE_COOKIE === '1';
  return `${cookieName(env, devHost)}=${value}; Max-Age=${COOKIE_LIFE_S}; Path=/; HttpOnly; SameSite=Strict${dev ? '' : '; Secure'}`;
}

/** True when the cookie is valid. `renew` is a fresh Set-Cookie when under half its life is left. */
export async function checkRequest(
  request: Request,
  env: Env,
  nowS: number,
  devHost = false,
): Promise<{ ok: boolean; renew?: string }> {
  const secret = env.SESSION_SECRET as string;
  const value = readCookie(request.headers.get('cookie'), cookieName(env, devHost));
  const res = await verifySession(secret, value, nowS);
  if (!res.ok) return { ok: false };
  if (res.expiresAtS - nowS < COOKIE_LIFE_S / 2) {
    const fresh = await signSession(secret, nowS + COOKIE_LIFE_S);
    return { ok: true, renew: sessionCookie(env, fresh, devHost) };
  }
  return { ok: true };
}

/** Bearer token check (shopping). */
export async function checkBearer(request: Request, token: string): Promise<boolean> {
  const h = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  if (!m) return false;
  return safeEqual(m[1] as string, token);
}

/** Origin must match the page origin (CSRF guard for login). A missing Origin is refused. */
export function originOk(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return origin === new URL(request.url).origin;
}
