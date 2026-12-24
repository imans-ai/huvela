/**
 * How relationships end and follow one another (ADR 0014 item 5; ADR 0015 item 5). Pure.
 *
 * - The status arithmetic around the last day: a termination names the last day worked (inclusive)
 *   and writes `ended` from the day after; a reinstatement removes the end from that same day, so
 *   the ended row stays in history as what was believed before.
 * - The rules every chain follows whatever the country: the predecessor ended before the successor
 *   starts, a transfer or a succession changes the Legal Entity, a conversion keeps it. The pack's
 *   `validateChain` adds the country's rules on top; its verdict is surfaced unchanged.
 * - The pre-fill of a transfer between Legal Entities: the origin's current facts become the
 *   destination's proposed values, and what is history (extensions, the pack's own fields, the
 *   status) is never copied.
 */
import { LocalDate } from '../../../../../kernel/time';
import type { RecordState } from '../../core/domain/status';
import type { RelationshipKind } from '../../core/domain/traits';
import type { ChainVerdict, ReviewFinding } from '../../core/ports';
import type { SuccessionKind } from '../../core/schema';

/**
 * The reason classes of a termination in the `generic` pack: the starter items of the Movement
 * reason Catalog a termination offers. A pack maps them to its official motives.
 */
export const TERMINATION_REASONS = [
  'resignation', 'dismissal_without_cause', 'dismissal_for_cause', 'mutual_agreement', 'end_of_term', 'retirement', 'death', 'group_transfer',
] as const;
export type TerminationReason = (typeof TERMINATION_REASONS)[number];

/** The day the `ended` status starts: the day after the last day worked. */
export const endedFrom = (lastDay: LocalDate): LocalDate => LocalDate.addDays(lastDay, 1);

/** The last day worked of a termination whose Movement takes effect on `effectiveDate`. */
export const lastDayOf = (effectiveDate: LocalDate): LocalDate => LocalDate.addDays(effectiveDate, -1);

/** A relationship as the ending rules read it. */
export interface EndingSubject {
  readonly recordState: RecordState;
  readonly start: LocalDate;
  /** The projected last day; `null` while open-ended. */
  readonly end: LocalDate | null;
}

/** Why a termination with this last day is refused, or `null`. */
export function terminationIssue(subject: EndingSubject, lastDay: LocalDate): string | null {
  if (subject.recordState !== 'confirmed') return 'not_confirmed';
  if (subject.end !== null) return 'already_ended';
  if (LocalDate.compare(lastDay, subject.start) < 0) return 'last_day_before_start';
  return null;
}

/**
 * Why a reinstatement is refused, or `null`. A termination whose last day is today or ahead has not
 * taken effect: it is cancelled, not reinstated.
 */
export function reinstatementIssue(subject: EndingSubject, today: LocalDate): string | null {
  if (subject.recordState !== 'confirmed') return 'not_confirmed';
  if (subject.end === null) return 'not_ended';
  if (LocalDate.compare(subject.end, today) >= 0) return 'termination_not_in_effect';
  return null;
}

/** Why an applied termination taking effect on `effectiveDate` may not be cancelled, or `null`. */
export function cancellationIssue(effectiveDate: LocalDate, today: LocalDate): string | null {
  return LocalDate.compare(effectiveDate, today) > 0 ? null : 'termination_in_effect';
}

/** Leaving: the relationship ends on or after today, within `horizonDays`. */
export function isLeaving(end: LocalDate | null, today: LocalDate, horizonDays: number): boolean {
  if (end === null) return false;
  return LocalDate.compare(end, today) >= 0 && LocalDate.compare(end, LocalDate.addDays(today, horizonDays)) <= 0;
}

/** Ended on a date: confirmed, and its last day is before the date. */
export function isEndedOn(subject: EndingSubject, date: LocalDate): boolean {
  return subject.recordState === 'confirmed' && subject.end !== null && LocalDate.compare(subject.end, date) < 0;
}

/** A former worker on a date: some confirmed relationship, every one of them ended. */
export function isFormerWorker(relationships: readonly EndingSubject[], date: LocalDate): boolean {
  const confirmed = relationships.filter(item => item.recordState === 'confirmed');
  return confirmed.length > 0 && confirmed.every(item => isEndedOn(item, date));
}

// ---------------------------------------------------------------------------------------------
// chains

/** The predecessor as the chain rules read it; `end` is the last day, planned when a transfer is being decided. */
export interface ChainPredecessor {
  readonly personId: string;
  readonly legalEntityId: string;
  readonly kind: RelationshipKind;
  readonly recordState: RecordState;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly recognisedServiceFrom: LocalDate | null;
}

/** The successor being drafted. */
export interface ChainSuccessor {
  readonly legalEntityId: string;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
}

export interface ChainIssue {
  readonly severity: 'error' | 'warning';
  readonly rule: string;
}

/**
 * The rules every chain follows: the predecessor is confirmed and ended before the successor starts;
 * a group transfer or a succession moves to another Legal Entity and follows on the next day; a
 * conversion stays in the Legal Entity, changes the kind and follows on the next day; a rehire right
 * after the end in the same Legal Entity is suspicious (a reinstatement or a conversion, perhaps).
 */
export function chainIssues(kind: SuccessionKind, predecessor: ChainPredecessor, successor: ChainSuccessor): ChainIssue[] {
  const issues: ChainIssue[] = [];
  if (predecessor.recordState !== 'confirmed') return [{ severity: 'error', rule: 'predecessor_not_confirmed' }];
  if (predecessor.end === null) return [{ severity: 'error', rule: 'predecessor_not_ended' }];
  if (LocalDate.compare(successor.start, predecessor.end) <= 0) issues.push({ severity: 'error', rule: 'overlaps_predecessor' });
  const nextDay = LocalDate.compare(successor.start, endedFrom(predecessor.end)) === 0;
  const sameEntity = successor.legalEntityId === predecessor.legalEntityId;
  switch (kind) {
    case 'group_transfer':
    case 'succession':
      if (sameEntity) issues.push({ severity: 'error', rule: 'same_legal_entity' });
      if (!nextDay) issues.push({ severity: 'warning', rule: 'gap_after_predecessor' });
      break;
    case 'conversion':
      if (!sameEntity) issues.push({ severity: 'error', rule: 'conversion_other_entity' });
      if (successor.kind === predecessor.kind) issues.push({ severity: 'warning', rule: 'conversion_same_kind' });
      if (!nextDay) issues.push({ severity: 'warning', rule: 'gap_after_predecessor' });
      break;
    case 'rehire':
      if (sameEntity && nextDay) issues.push({ severity: 'warning', rule: 'rehire_without_gap' });
      break;
  }
  return issues;
}

/**
 * The seniority a successor starts with when none is typed: a group transfer or a succession carries
 * the predecessor's (or its start); a rehire and a conversion start afresh. Statutory seniority is
 * never computed here: packs and payroll read the chain.
 */
export function defaultRecognisedService(kind: SuccessionKind, predecessor: Pick<ChainPredecessor, 'start' | 'recognisedServiceFrom'> | null): LocalDate | null {
  if (predecessor === null) return null;
  if (kind === 'group_transfer' || kind === 'succession') return predecessor.recognisedServiceFrom ?? predecessor.start;
  return null;
}

/** Why a recognised-service date is refused, or `null`: it cannot be after the relationship starts. */
export function recognisedServiceIssue(value: LocalDate | null, start: LocalDate): string | null {
  if (value === null) return null;
  return LocalDate.compare(value, start) > 0 ? 'recognised_after_start' : null;
}

/** A pack verdict as a list of findings for the Movement's review, unchanged. */
export function verdictFindings(verdict: ChainVerdict): { readonly errors: readonly ReviewFinding[]; readonly warnings: readonly ReviewFinding[] } {
  if (verdict.verdict === 'block') return { errors: verdict.findings, warnings: [] };
  if (verdict.verdict === 'warn') return { errors: [], warnings: verdict.findings };
  return { errors: [], warnings: [] };
}

// ---------------------------------------------------------------------------------------------
// the pre-fill of a transfer between Legal Entities

/** The contract terms as the origin holds them (the core group's stored shape). */
interface StoredTerms {
  readonly workerCategory?: string | null;
  readonly contractType?: string | null;
  readonly contractSubtype?: string | null;
  readonly plannedEnd?: LocalDate | null;
  readonly weeklyHours?: string | null;
  readonly fullTimeEquivalent?: string | null;
  readonly serviceDescription?: string | null;
}

/** What a transfer never copies: the status is the destination's own hire; history stays with the origin. */
export const NOT_COPIED = ['status'] as const;

export interface TransferProposal {
  /** The destination's proposed values by fact-group code, as a draft takes them. */
  readonly proposed: Readonly<Record<string, unknown>>;
  /** The groups taken from the origin (not overridden). */
  readonly copied: readonly string[];
}

/**
 * The destination's proposed values: each group the origin holds today, as a new value (overridden
 * whole by what the caller sends for it). The contract terms keep their type, term and hours; the
 * Worker Category and the pack's subtype only when the destination's country is the same (another
 * pack's codes mean nothing there); extensions and the pack's own fields are history and stay with
 * the origin. The destination's groups then validate everything against its own pack and structure.
 */
export function transferProposal(input: {
  readonly current: Readonly<Record<string, unknown>>;
  readonly overrides: Readonly<Record<string, unknown>>;
  readonly sameCountry: boolean;
}): TransferProposal {
  const proposed: Record<string, unknown> = {};
  const copied: string[] = [];
  for (const [code, value] of Object.entries(input.current)) {
    if ((NOT_COPIED as readonly string[]).includes(code) || value === null || value === undefined) continue;
    if (input.overrides[code] !== undefined) continue;
    proposed[code] = code === 'contract_terms' ? termsInput(value as StoredTerms, input.sameCountry) : value;
    copied.push(code);
  }
  for (const [code, value] of Object.entries(input.overrides)) {
    if ((NOT_COPIED as readonly string[]).includes(code) || value === undefined) continue;
    proposed[code] = value;
  }
  return { proposed, copied };
}

function termsInput(terms: StoredTerms, sameCountry: boolean): Record<string, unknown> {
  return {
    category: sameCountry ? terms.workerCategory ?? null : null,
    contractType: terms.contractType ?? 'indefinite',
    contractSubtype: sameCountry ? terms.contractSubtype ?? null : null,
    plannedEnd: terms.plannedEnd ?? null,
    weeklyHours: terms.weeklyHours ?? null,
    fullTimeEquivalent: terms.fullTimeEquivalent ?? null,
    serviceDescription: terms.serviceDescription ?? null,
  };
}
