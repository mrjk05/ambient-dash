export type Kind = 'kad' | 'fam' | 'per';

export interface NormEvent {
  title: string;
  detail: string;
  location: string;
  /** ms. All-day: home midnight of the first day. */
  start: number;
  /** ms. All-day: home midnight after the last day. */
  end: number;
  allDay: boolean;
  kind: Kind;
  big: boolean;
  birthday: boolean;
  /** An all-day event whose title has a money amount, like "Gym - $43". Not shown as an event. */
  bill?: { name: string; amount: string };
}

export interface CalendarConfig {
  me: string[];
  calendars: { name: string; kind: Kind; url: string }[];
}
