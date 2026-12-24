/**
 * The rules of the three protected records, as pure functions.
 *
 * - A Voluntary Self-identification answer is in one of three states: not asked, declined, or a
 *   value among the question's options.
 * - "Prefer not to say" in a Statutory Declaration becomes the official "not informed" code only
 *   through the pack's mapping; without one, nothing official is sent for it.
 * - Quota Eligibility on a date: an eligibility past its last valid day is `expired`; one ending
 *   within the lead time is expiring.
 */
import { LocalDate } from '../../../../../kernel/time';

export type SelfIdentificationQuestion = 'gender_identity' | 'sexual_orientation' | 'race' | 'disability';

/**
 * The options of each question, self-described categories for diversity, never the statutory
 * tables (the Statutory Declaration is a separate record and is never filled from these).
 */
export const SELF_IDENTIFICATION_OPTIONS: Readonly<Record<SelfIdentificationQuestion, readonly string[]>> = {
  gender_identity: ['woman', 'man', 'non_binary', 'another'],
  sexual_orientation: ['heterosexual', 'lesbian_or_gay', 'bisexual', 'another'],
  race: ['white', 'black', 'brown', 'asian', 'indigenous', 'another'],
  disability: ['no', 'yes'],
};

export type AnswerState
  = | { readonly state: 'not_asked' }
    | { readonly state: 'declined' }
    | { readonly state: 'value'; readonly value: string };

/** The state of a stored answer; a question with no row is `not_asked`. */
export function answerState(row: { readonly answer: string; readonly value: string | null } | undefined): AnswerState {
  if (!row || row.answer === 'not_asked') return { state: 'not_asked' };
  if (row.answer === 'declined') return { state: 'declined' };
  return row.value === null ? { state: 'not_asked' } : { state: 'value', value: row.value };
}

/** Checks an answer the person gave: a value must be one of the question's options. `null` when valid, else the rule. */
export function answerProblem(question: SelfIdentificationQuestion, answer: AnswerState): 'unknown_option' | null {
  if (answer.state !== 'value') return null;
  return SELF_IDENTIFICATION_OPTIONS[question].includes(answer.value) ? null : 'unknown_option';
}

/**
 * The official code of a Statutory Declaration field: its value, or for a declined answer the
 * pack's "not informed" code when the pack maps one; `null` when nothing official can be sent.
 */
export function officialDeclarationValue(declaration: { readonly answer: 'value' | 'declined'; readonly value: string | null }, notInformedCode: string | null): string | null {
  if (declaration.answer === 'value') return declaration.value;
  return notInformedCode;
}

export type QuotaStatus = 'pending' | 'eligible' | 'not_eligible' | 'expired';

/** Days before the last valid day from which an eligibility shows as expiring. */
export const QUOTA_EXPIRY_LEAD_DAYS = 30;

/** The status of an eligibility on a date: an `eligible` one past its last valid day is `expired`. */
export function quotaStatusOn(record: { readonly status: QuotaStatus; readonly validUntil: LocalDate | null }, on: LocalDate): QuotaStatus {
  if (record.status === 'eligible' && record.validUntil !== null && LocalDate.isBefore(record.validUntil, on)) return 'expired';
  return record.status;
}

/** Whether an eligibility in force ends within the lead time of a date. */
export function quotaExpiring(record: { readonly status: QuotaStatus; readonly validUntil: LocalDate | null }, on: LocalDate, leadDays = QUOTA_EXPIRY_LEAD_DAYS): boolean {
  if (quotaStatusOn(record, on) !== 'eligible' || record.validUntil === null) return false;
  return LocalDate.daysBetween(on, record.validUntil) <= leadDays;
}
