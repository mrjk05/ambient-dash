// Build small ICS feeds for tests. All names are invented.
export interface Ev {
  uid?: string;
  summary?: string;
  /** Full DTSTART line value, e.g. ";TZID=Australia/Sydney:20261215T090000" or ":20261215T090000Z" or ";VALUE=DATE:20261215" */
  start: string;
  end?: string;
  extra?: string[];
}

export function vevent(e: Ev): string {
  return [
    'BEGIN:VEVENT',
    `UID:${e.uid ?? 'u-' + Math.random().toString(36).slice(2)}`,
    `SUMMARY:${e.summary ?? 'Test event'}`,
    `DTSTART${e.start}`,
    ...(e.end ? [`DTEND${e.end}`] : []),
    ...(e.extra ?? []),
    'END:VEVENT',
  ].join('\r\n');
}

export const SYDNEY_VTZ = [
  'BEGIN:VTIMEZONE',
  'TZID:Australia/Sydney',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+1000',
  'TZOFFSETTO:+1100',
  'TZNAME:AEDT',
  'DTSTART:19701004T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+1100',
  'TZOFFSETTO:+1000',
  'TZNAME:AEST',
  'DTSTART:19700405T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
].join('\r\n');

export const OUTLOOK_VTZ = SYDNEY_VTZ.replace('TZID:Australia/Sydney', 'TZID:AUS Eastern Standard Time');

export function feed(events: string[], zones: string[] = []): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', ...zones, ...events, 'END:VCALENDAR', ''].join('\r\n');
}
