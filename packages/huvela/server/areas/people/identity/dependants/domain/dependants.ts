/**
 * The rules of Dependants and their Designations, as pure functions.
 *
 * - The minor marker: under the age of majority on a date, from the birth date.
 * - A Designation's validity on a date, and whether its evidence is due.
 * - Retention: a Dependant is kept as long as the longest retention among its Designations.
 * - Disposal: a Dependant with no Designation in force for 90 days is proposed for disposal.
 * - The exclusive-purpose check: the same human claimed twice for one exclusive purpose, by two
 *   Persons (two employed parents), over overlapping periods.
 */
import { LocalDate } from '../../../../../kernel/time';

/** The age of majority when the pack does not say otherwise. */
export const DEFAULT_AGE_OF_MAJORITY = 18;

/** Days without any Designation after which a Dependant is proposed for disposal. */
export const UNDESIGNATED_DISPOSAL_DAYS = 90;

/** Days before a due date from which evidence or an expiry shows as due soon. */
export const DUE_SOON_DAYS = 30;

/** Whether a Dependant born on `birthDate` is a minor on `on`; unknown birth date: treated as a minor (the cautious reading). */
export function isMinor(birthDate: LocalDate | null, on: LocalDate, ageOfMajority = DEFAULT_AGE_OF_MAJORITY): boolean {
  if (birthDate === null) return true;
  return LocalDate.isAfter(LocalDate.addYears(birthDate, ageOfMajority), on);
}

export interface Validity {
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
}

export type ValidityOn = 'not_yet' | 'in_force' | 'ended';

export function validityOn(validity: Validity, on: LocalDate): ValidityOn {
  if (LocalDate.isAfter(validity.validFrom, on)) return 'not_yet';
  if (validity.validTo !== null && LocalDate.isBefore(validity.validTo, on)) return 'ended';
  return 'in_force';
}

/** Whether two validities share at least one day. */
export function overlaps(a: Validity, b: Validity): boolean {
  const aEndsBeforeB = a.validTo !== null && LocalDate.isBefore(a.validTo, b.validFrom);
  const bEndsBeforeA = b.validTo !== null && LocalDate.isBefore(b.validTo, a.validFrom);
  return !aEndsBeforeB && !bEndsBeforeA;
}

export type EvidenceStatus = 'none_owed' | 'held' | 'due_soon' | 'overdue';

/**
 * Where a Designation's evidence stands on a date: nothing owed, owed and held, due within
 * `DUE_SOON_DAYS`, or past its due date. Computed at read time, so a stalled tick still shows it.
 */
export function evidenceStatus(input: { readonly evidenceDueOn: LocalDate | null; readonly evidenceCount: number }, on: LocalDate): EvidenceStatus {
  if (input.evidenceDueOn === null) return input.evidenceCount > 0 ? 'held' : 'none_owed';
  if (LocalDate.isBefore(input.evidenceDueOn, on)) return 'overdue';
  if (LocalDate.daysBetween(on, input.evidenceDueOn) <= DUE_SOON_DAYS) return 'due_soon';
  return input.evidenceCount > 0 ? 'held' : 'none_owed';
}

/**
 * The day the evidence of a Designation is due next: never when the purpose asks none; when none
 * is held, `dueDays` after the start; when the purpose renews it every `periodicityMonths`, that
 * many months after the start, again and again, the first such day on or after `on`.
 */
export function nextEvidenceDue(input: {
  readonly validFrom: LocalDate;
  readonly evidenceRequired: boolean;
  readonly evidenceCount: number;
  readonly dueDays: number;
  readonly periodicityMonths: number | null;
}, on: LocalDate): LocalDate | null {
  if (!input.evidenceRequired) return null;
  if (input.evidenceCount === 0) return LocalDate.addDays(input.validFrom, input.dueDays);
  if (input.periodicityMonths === null || input.periodicityMonths <= 0) return null;
  let due = LocalDate.addMonths(input.validFrom, input.periodicityMonths);
  while (LocalDate.isBefore(due, on)) due = LocalDate.addMonths(due, input.periodicityMonths);
  return due;
}

/** A Designation as the retention and disposal rules need it. */
export interface DesignationSpan extends Validity {
  /** Whether it was ever in force (applied); proposals never applied do not keep a Dependant. */
  readonly applied: boolean;
  /** The retention its purpose declares, in months after its end. */
  readonly retentionMonths: number | null;
}

/**
 * The retention of a Dependant: the longest among its applied Designations, in months after each
 * one's end. `null` months on any Designation means "retain without end" and wins. `none` when it
 * has no applied Designation: the 90-day rule applies instead.
 */
export function dependantRetention(designations: readonly DesignationSpan[]): { readonly kind: 'none' } | { readonly kind: 'retain' } | { readonly kind: 'months'; readonly months: number } {
  const applied = designations.filter(item => item.applied);
  if (applied.length === 0) return { kind: 'none' };
  if (applied.some(item => item.retentionMonths === null)) return { kind: 'retain' };
  return { kind: 'months', months: Math.max(...applied.map(item => item.retentionMonths ?? 0)) };
}

export type DisposalProposal
  = | { readonly state: 'kept' }
    | { readonly state: 'pending'; readonly undesignatedSince: LocalDate; readonly proposedOn: LocalDate }
    | { readonly state: 'proposed'; readonly undesignatedSince: LocalDate; readonly proposedOn: LocalDate };

/**
 * Whether a Dependant is proposed for disposal on a date: kept while an applied Designation is in
 * force or starts later; otherwise counted from the day after the last applied Designation ended
 * (or from the day the Dependant was recorded, when it never had one), and proposed once
 * `UNDESIGNATED_DISPOSAL_DAYS` have passed.
 */
export function dependantDisposal(input: { readonly recordedOn: LocalDate; readonly designations: readonly DesignationSpan[] }, on: LocalDate): DisposalProposal {
  const applied = input.designations.filter(item => item.applied);
  if (applied.some(item => validityOn(item, on) !== 'ended')) return { state: 'kept' };
  const ends = applied.map(item => LocalDate.addDays(item.validTo!, 1));
  const undesignatedSince = ends.reduce((latest, day) => LocalDate.max(latest, day), input.recordedOn);
  const proposedOn = LocalDate.addDays(undesignatedSince, UNDESIGNATED_DISPOSAL_DAYS);
  return { state: LocalDate.isAfter(proposedOn, on) ? 'pending' : 'proposed', undesignatedSince, proposedOn };
}

/** What identifies the same human across two Persons' Dependants. */
export interface DependantIdentity {
  readonly identifier: { readonly scheme: string; readonly country: string; readonly value: string } | null;
  readonly linkedPersonId: string | null;
  readonly name: string;
  readonly birthDate: LocalDate | null;
}

const normalisedName = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Whether two Dependant rows are the same human: the same Identifier, or the same linked Person,
 * or, when neither has an Identifier, the same name and birth date.
 */
export function sameHuman(a: DependantIdentity, b: DependantIdentity): boolean {
  if (a.identifier && b.identifier) {
    return a.identifier.scheme === b.identifier.scheme && a.identifier.country === b.identifier.country && a.identifier.value === b.identifier.value;
  }
  if (a.linkedPersonId !== null && a.linkedPersonId === b.linkedPersonId) return true;
  if (a.identifier || b.identifier) return false;
  return a.birthDate !== null && a.birthDate === b.birthDate && normalisedName(a.name) === normalisedName(b.name);
}

/** A claim of a purpose for a Dependant by a Person. */
export interface Claim extends Validity {
  readonly personId: string;
  readonly dependant: DependantIdentity;
  readonly purpose: string;
}

export type Exclusivity = 'warn' | 'block';

/**
 * How exclusive a purpose is: what the purpose says of itself, else a warning when the serving
 * pack lists it among its exclusive purposes, else not at all.
 */
export function exclusivityOf(own: Exclusivity | null | undefined, listedByPack: boolean): Exclusivity | null {
  if (own) return own;
  return listedByPack ? 'warn' : null;
}

/**
 * The exclusive-purpose check: the claims of other Persons for the same human and purpose whose
 * validity overlaps the new one. Empty when the purpose is not exclusive.
 */
export function exclusiveConflicts(candidate: Claim, others: readonly Claim[], exclusivity: Exclusivity | null): readonly Claim[] {
  if (exclusivity === null) return [];
  return others.filter(other => other.personId !== candidate.personId
    && other.purpose === candidate.purpose
    && sameHuman(other.dependant, candidate.dependant)
    && overlaps(other, candidate));
}
