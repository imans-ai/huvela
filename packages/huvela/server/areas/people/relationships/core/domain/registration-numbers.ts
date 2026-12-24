/**
 * Registration Numbers: the format the Organization chooses for a Legal Entity's Registration
 * Series, and how a number typed by hand is read back into the series. Pure.
 *
 * A format is literal text around exactly one `{seq}` or `{seq:N}` (zero-padded to N digits), such
 * as `{seq:6}` or `M-{seq:5}`. A typed number that matches the format tells the series where to
 * continue; one that does not match (an older numbering) is kept as typed and moves nothing.
 */

const SEQ = /\{seq(?::(\d{1,2}))?\}/g;
const MAX_LENGTH = 40;

/** The default format: six digits, zero-padded. */
export const DEFAULT_REGISTRATION_FORMAT = '{seq:6}';

/** Whether a format has exactly one sequence placeholder, no other placeholder, and fits a number. */
export function isRegistrationFormat(format: string): boolean {
  if (format.length === 0 || format.length > MAX_LENGTH) return false;
  const placeholders = [...format.matchAll(SEQ)];
  if (placeholders.length !== 1) return false;
  return !/[{}]/.test(format.replace(SEQ, ''));
}

/** The number `sequence` written in `format`. */
export function formatRegistration(format: string, sequence: number): string {
  return format.replace(SEQ, (_match, width?: string) => String(sequence).padStart(Number(width ?? 0), '0'));
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The sequence a number typed by hand stands for in `format`, or `null` when it does not follow the format. */
export function sequenceOf(format: string, typed: string): number | null {
  if (!isRegistrationFormat(format)) return null;
  const [match] = [...format.matchAll(SEQ)];
  const before = format.slice(0, match!.index);
  const after = format.slice(match!.index! + match![0].length);
  const width = match![1] ? Number(match![1]) : 1;
  const found = new RegExp(`^${escape(before)}(\\d{${width},})${escape(after)}$`).exec(typed);
  if (!found) return null;
  const value = Number(found[1]);
  return Number.isSafeInteger(value) ? value : null;
}

/** A typed number as stored: trimmed, inner whitespace removed, at most 40 characters; `null` when empty or too long. */
export function cleanRegistration(typed: string | null | undefined): string | null {
  const cleaned = (typed ?? '').replace(/\s+/g, '');
  if (cleaned.length === 0 || cleaned.length > MAX_LENGTH) return null;
  return cleaned;
}
