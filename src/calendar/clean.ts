// Title cleaning and "is it a place" checks.

const PREFIX = /^\s*(?:re|fw|fwd|invitation|updated invitation|confirmed)\s*[:|]\s*/i;

/** The "wait for it" marks: hourglass with or without the emoji selector. */
const MARKER = /[\u23F3\u231B]\uFE0F?/gu;
export const hasMarker = (raw: string): boolean => /[\u23F3\u231B]/u.test(raw);

export interface CleanTitle {
  title: string;
  detail: string;
}

/** Strip RE:/FW:/Invitation: noise and split "Meeting with X to discuss Y". Never returns an empty title. */
export function cleanTitle(raw: string | null | undefined): CleanTitle {
  const original = (raw ?? '').replace(MARKER, ' ').replace(/\s+/g, ' ').trim();
  let t = original;
  let guard = 0;
  let hadInvite = false;
  while (guard++ < 10 && PREFIX.test(t)) {
    if (/^\s*(?:updated )?invitation\s*:/i.test(t)) hadInvite = true;
    t = t.replace(PREFIX, '');
  }
  // Google invitation subjects end with " @ Mon Dec 15, 2025 2pm - 3pm (AEDT) (name@example.com)"
  if (hadInvite) t = t.replace(/\s@\s(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Every|Daily|Weekly)\b.*$/i, '');
  t = t.trim();
  let detail = '';
  const m = /^meeting with\s+(.+?)\s+to discuss\s+(.+)$/i.exec(t);
  if (m && m[1] && m[2]) {
    t = m[1].trim();
    detail = m[2].trim();
  }
  if (!t) t = original.replace(PREFIX, '').trim() || 'Busy';
  return { title: t, detail };
}

const VIDEO = /(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|gotomeeting\.com|bluejeans\.com|skype\.com)/i;
const VIDEO_NAME = /^\s*(?:microsoft teams(?: meeting)?|zoom(?: meeting)?|google meet|webex(?: meeting)?|skype(?: meeting)?|online|virtual|teams meeting|video call|phone|call)\s*$/i;

/** A real place: not empty, not just a video link or "Microsoft Teams Meeting". */
export function isRealLocation(loc: string | null | undefined): boolean {
  const s = (loc ?? '').trim();
  if (!s) return false;
  if (VIDEO_NAME.test(s)) return false;
  if (/^https?:\/\//i.test(s) || VIDEO.test(s)) return false;
  return true;
}

/** Short form for a small line: the part before the first comma. */
export function shortLocation(loc: string): string {
  const first = loc.split(/[,\n]/)[0]?.trim() ?? '';
  const out = first || loc.trim();
  return out.length > 60 ? out.slice(0, 59) + '…' : out;
}

export const isBirthday = (title: string): boolean => /\b(?:birthday|bday|b-day)\b/i.test(title);

// "Gym - $43", "Rent $1,800.50 monthly", "$43 - Gym": the amount ends the title, or starts it before a dash.
// "Bring $2 coins" is not a bill.
const AMOUNT = '(?:AU|US|NZ|CA|A)?\\$\\s?(\\d{1,3}(?:[, ]\\d{3})+|\\d+)(\\.\\d{1,2})?(?![\\d.,]*\\d)';
const AFTER = '(?:[\\s)\\]|,-]*(?:\\/|per|a)?\\s*(?:month|week|fortnight|year|monthly|weekly|fortnightly|yearly|pm|pw|pa|due|paid|aud))?';
const BILL_END = new RegExp('^(.*?)[\\s\\-–—:|,(\\[]*' + AMOUNT + AFTER + '[\\s)\\].!]*$', 'i');
const BILL_START = new RegExp('^\\s*' + AMOUNT + '\\s*[-–—:|]\\s*(.+)$', 'i');

/** Split a title into the bill name and the amount. Null when it is not a bill. */
export function detectBill(title: string): { name: string; amount: string } | null {
  const e = BILL_END.exec(title);
  const s = e ? null : BILL_START.exec(title);
  const [name, whole, cents] = e ? [e[1], e[2], e[3]] : s ? [s[3], s[1], s[2]] : [];
  if (!whole) return null;
  const amount = '$' + whole.replace(/[, ]/g, '').replace(/\B(?=(\d{3})+$)/g, ',') + (cents ?? '');
  return { name: (name ?? '').replace(/\s+/g, ' ').trim() || 'Bill', amount };
}
