// Fetching one calendar feed. Errors carry a FIXED code only. Never put a URL or feed text in an error.

export type FeedCode = 'http' | 'too_big' | 'not_calendar' | 'redirect' | 'parse' | 'timeout' | 'network';

export class FeedError extends Error {
  readonly code: FeedCode;
  constructor(code: FeedCode) {
    super(code);
    this.name = 'FeedError';
    this.code = code;
  }
}

/** Fixed category for any error, safe to log. */
export function errorCode(e: unknown): FeedCode | 'unexpected' {
  if (e instanceof FeedError) return e.code;
  const name = e instanceof Error ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return 'timeout';
  if (name === 'TypeError') return 'network';
  return 'unexpected';
}

export const MAX_FEED_BYTES = 20 * 1024 * 1024;
export const MAX_REDIRECTS = 3;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** Fetch a feed. Follows at most 3 redirects by hand, https only (http only when allowHttp, for local dev). */
export async function fetchFeed(url: string, fetchFn: typeof fetch, allowHttp = false, timeoutMs = 8000): Promise<string> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetchFn(current, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'text/calendar, text/plain, */*' } });
    } catch (e) {
      throw new FeedError(errorCode(e) === 'timeout' ? 'timeout' : 'network');
    }
    if (REDIRECT_STATUS.has(res.status)) {
      const loc = res.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) throw new FeedError('redirect');
      let next: URL;
      try {
        next = new URL(loc, current);
      } catch {
        throw new FeedError('redirect');
      }
      if (next.protocol !== 'https:' && !(allowHttp && next.protocol === 'http:')) throw new FeedError('redirect');
      current = next.toString();
      continue;
    }
    if (!res.ok) throw new FeedError('http');
    if (Number(res.headers.get('content-length') ?? '0') > MAX_FEED_BYTES) throw new FeedError('too_big');
    let body: string;
    try {
      body = await res.text();
    } catch (e) {
      throw new FeedError(errorCode(e) === 'timeout' ? 'timeout' : 'network');
    }
    if (body.length > MAX_FEED_BYTES) throw new FeedError('too_big');
    if (!body.includes('BEGIN:VCALENDAR')) throw new FeedError('not_calendar');
    // A cut-off download must never pass for a calendar with nothing on.
    if (!/END:VCALENDAR\s*$/.test(body.slice(-200))) throw new FeedError('not_calendar');
    return body;
  }
  throw new FeedError('redirect');
}
