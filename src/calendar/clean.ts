// Title cleaning and "is it a place" checks.

const PREFIX = /^\s*(?:re|fw|fwd|invitation|updated invitation|confirmed)\s*[:|]\s*/i;

export interface CleanTitle {
  title: string;
  detail: string;
}

/** Strip RE:/FW:/Invitation: noise and split "Meeting with X to discuss Y". Never returns an empty title. */
export function cleanTitle(raw: string | null | undefined): CleanTitle {
  const original = (raw ?? '').replace(/\s+/g, ' ').trim();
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
