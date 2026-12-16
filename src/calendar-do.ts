// The Durable Object that owns all calendar fetching, parsing and storage (one named instance).
import type { Env } from './env.js';
import { applySettings } from './settings.js';
import type { AiLike } from './calendar/titles.js';
import { CalendarCore, type Storage } from './calendar/store.js';

export class CalendarStore {
  private readonly core: CalendarCore;

  constructor(private readonly state: DurableObjectState, private readonly env: Env) {
    applySettings(env);
    this.core = new CalendarCore(state.storage as unknown as Storage, env.CALENDARS, fetch, {
      ai: env.AI as unknown as AiLike | undefined,
      off: (env.SHORT_TITLES ?? '').trim().toLowerCase() === 'off',
    });
  }

  /** POST with { dev: boolean }. Returns the stored calendar section at once. */
  async fetch(request: Request): Promise<Response> {
    applySettings(this.env);
    let dev = false;
    try {
      dev = ((await request.json()) as { dev?: unknown }).dev === true;
    } catch {
      dev = false;
    }
    return Response.json(await this.core.read(Date.now(), dev));
  }

  /** The refresh. Runs in its own invocation, so it is not held to a page request's budget. */
  async alarm(): Promise<void> {
    applySettings(this.env);
    await this.core.refresh(Date.now());
  }
}
