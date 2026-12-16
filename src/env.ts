export interface Env {
  DASH: KVNamespace;
  /** Durable Object namespace: owns all calendar fetching, parsing and storage. */
  CAL: DurableObjectNamespace;
  /** Random 32 bytes. Unlocks the screen. */
  DASH_KEY?: string;
  /** Signs cookies. */
  SESSION_SECRET?: string;
  /** Write-only token for the phone. */
  SHOPPING_TOKEN?: string;
  /** JSON: { me: string[], calendars: { name, kind, url }[] } */
  CALENDARS?: string;
  /** Home time zone, an IANA name like "Europe/London". */
  TIMEZONE?: string;
  /** Home position for the weather, in decimal degrees. */
  LATITUDE?: string;
  LONGITUDE?: string;
  /** Workers AI binding. Writes short titles. Optional: without it a simple rule shortens titles. */
  AI?: Ai;
  /** "off" turns title shortening off completely. */
  SHORT_TITLES?: string;
  /** Local dev only (.dev.vars). All DEV_* settings are ignored unless the request host is localhost or 127.0.0.1.
   *  Plain-http cookie named "dash". Never set in production. */
  DEV_INSECURE_COOKIE?: string;
  /** Local dev only (.dev.vars): replaces the Open-Meteo URL, for offline tests. */
  DEV_WEATHER_URL?: string;
}

export const MIN_SECRET_LENGTH = 32;
export const MIN_TOKEN_LENGTH = 24;
