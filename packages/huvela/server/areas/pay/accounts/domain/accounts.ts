/**
 * Payment Accounts as pure rules. No I/O.
 *
 * - A Payment Account belongs to the Person; its scheme and details are typed by the pack serving
 *   the Legal Entity (Brazil: a bank account, or a Pix key). A country without a pack has the
 *   records-only schemes: an IBAN (checked with ISO 13616's mod-97) or a free reference.
 * - Details are never shown whole: every screen and every notification shows the masked label, the
 *   scheme and the last characters only.
 * - A request for a new destination takes effect only when someone other than the worker and the
 *   requester decides it, with a verification note.
 */
import { LocalDate } from '../../../../kernel/time';

export const REQUEST_STATES = ['pending', 'approved', 'refused', 'withdrawn'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const VERIFICATION_STATES = ['unverified', 'verified', 'refused'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

/** The schemes of a country without a pack. */
export const RECORDS_ONLY_SCHEMES = ['iban', 'free_reference'] as const;

/** An issue of proposed details: the field and the copy key. */
export interface AccountIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
}

/** Details as a scheme shapes them: the values to keep, the masked label to show, and what was wrong. */
export interface SchemeCheck {
  readonly details: Readonly<Record<string, string>>;
  readonly masked: string;
  readonly issues: readonly AccountIssue[];
}

/** One field of a scheme, so that a form can be drawn from what the server says. */
export interface SchemeField {
  readonly key: string;
  readonly kind: 'text' | 'digits' | 'code';
  /** The codes a `code` field takes. */
  readonly options?: readonly string[];
  readonly maxLength: number;
}

export interface SchemeDescription {
  readonly code: string;
  readonly labelKey: string;
  readonly fields: readonly SchemeField[];
}

const KEY = 'huvela.pay.accounts.errors';

/** The last characters of a value behind dots: `•••• 4321`. */
export function maskTail(value: string, visible = 4): string {
  const clean = value.replace(/\s+/g, '');
  if (clean.length <= visible) return `•••• ${clean}`;
  return `•••• ${clean.slice(-visible)}`;
}

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** ISO 13616 mod-97 check of an IBAN, spaces ignored. */
export function validIban(value: string): boolean {
  const iban = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const char of rearranged) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export const RECORDS_ONLY_DESCRIPTIONS: readonly SchemeDescription[] = [
  { code: 'iban', labelKey: 'huvela.pay.accounts.schemes.iban', fields: [{ key: 'iban', kind: 'text', maxLength: 42 }, { key: 'bic', kind: 'text', maxLength: 11 }] },
  { code: 'free_reference', labelKey: 'huvela.pay.accounts.schemes.free_reference', fields: [{ key: 'reference', kind: 'text', maxLength: 80 }] },
];

/** The records-only check of a scheme's details, for a country without a pack. */
export function checkRecordsOnly(scheme: string, raw: Readonly<Record<string, unknown>>): SchemeCheck {
  if (scheme === 'iban') {
    const iban = text(raw.iban, 42).replace(/\s+/g, '').toUpperCase();
    const bic = text(raw.bic, 11).toUpperCase();
    const issues: AccountIssue[] = [];
    if (!validIban(iban)) issues.push({ field: ['details', 'iban'], labelKey: `${KEY}.iban` });
    if (bic && !/^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(bic)) issues.push({ field: ['details', 'bic'], labelKey: `${KEY}.bic` });
    return { details: { iban, ...(bic ? { bic } : {}) }, masked: `IBAN ${maskTail(iban)}`, issues };
  }
  if (scheme === 'free_reference') {
    const reference = text(raw.reference, 80);
    return {
      details: { reference },
      masked: maskTail(reference),
      issues: reference.length >= 4 ? [] : [{ field: ['details', 'reference'], labelKey: `${KEY}.reference` }],
    };
  }
  return { details: {}, masked: '', issues: [{ field: ['scheme'], labelKey: `${KEY}.scheme` }] };
}

/**
 * Whether a destination decided on `decidedOn` falls inside the window before a payment date, both
 * days counted.
 */
export function changedRecently(input: { decidedOn: string; paymentDate: string; windowDays: number }): boolean {
  const gap = LocalDate.daysBetween(LocalDate.parse(input.decidedOn), LocalDate.parse(input.paymentDate));
  return gap >= 0 && gap <= input.windowDays;
}

/** Who may decide a request: never the worker, never the requester (four eyes, no sole authority). */
export function deciderRefusal(input: { deciderPersonId: string | null; deciderUserId: string; workerPersonId: string; requestedBy: string; requesterPersonId: string | null }): 'own_account' | 'own_request' | null {
  if (input.deciderPersonId !== null && input.deciderPersonId === input.workerPersonId) return 'own_account';
  if (input.deciderUserId === input.requestedBy) return 'own_request';
  if (input.deciderPersonId !== null && input.deciderPersonId === input.requesterPersonId) return 'own_request';
  return null;
}
