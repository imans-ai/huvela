/**
 * The eligibility of a Compensation Review: a set of closed predicates over one Employment
 * Relationship, evaluated with the reasons each relationship is in or out, so that the preview
 * explains every row and the launch freezes exactly what the preview showed. Pure.
 *
 * - Relationship Kinds (default `employee`), Legal Entities (within the review's scope),
 *   Establishments, units with their descendants, hired on or before a cut-off, a minimum tenure in
 *   whole months over the recognised service, and "not ended before the effective date".
 * - Named inclusions and exclusions, each with a reason, win over the predicates: an inclusion
 *   brings in someone the predicates leave out (never outside the review's Legal Entities), an
 *   exclusion takes out someone they keep.
 * - Proration: the months of service inside the review period over the months of the period, as a
 *   fraction with four places; whole months, the pack's rule being the simplest one until a pack
 *   declares another.
 * - No predicate reads protected leave, sex or any other protected fact.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export const ELIGIBLE_KINDS = ['employee', 'intern', 'officer'] as const;
export type EligibleKind = (typeof ELIGIBLE_KINDS)[number];

export interface NamedException {
  readonly relationshipId: Id;
  readonly reason: string;
}

export interface EligibilityRules {
  readonly kinds: readonly EligibleKind[];
  /** Empty: every Legal Entity of the review's scope. */
  readonly legalEntityIds: readonly Id[];
  /** Empty: any Establishment. */
  readonly establishmentIds: readonly Id[];
  /** Empty: any unit; otherwise these units and every unit below them. */
  readonly unitIds: readonly Id[];
  /** Hired on or before this day; `null`: no cut-off. */
  readonly hiredOnOrBefore: LocalDate | null;
  /** Whole months of recognised service on the effective date; `null`: none required. */
  readonly minimumTenureMonths: number | null;
  readonly includes: readonly NamedException[];
  readonly excludes: readonly NamedException[];
}

export const DEFAULT_ELIGIBILITY: EligibilityRules = {
  kinds: ['employee'],
  legalEntityIds: [],
  establishmentIds: [],
  unitIds: [],
  hiredOnOrBefore: null,
  minimumTenureMonths: null,
  includes: [],
  excludes: [],
};

/** What the predicates read about one relationship (the people port's facts, unknown facts as `null`). */
export interface CandidateFacts {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: string;
  readonly start: LocalDate;
  /** The last day (inclusive); `null` while open-ended. */
  readonly end: LocalDate | null;
  readonly serviceFrom: LocalDate;
  readonly establishmentId: Id | null;
  /** The unit and every unit above it, nearest first; empty when unknown. */
  readonly unitLine: readonly Id[];
}

export const ELIGIBILITY_REASONS = [
  'kind', 'legal_entity', 'establishment', 'unit', 'hired_after_cutoff', 'tenure', 'ended', 'excluded', 'included',
] as const;
export type EligibilityReason = (typeof ELIGIBILITY_REASONS)[number];

export interface EligibilityAnswer {
  readonly relationshipId: Id;
  readonly eligible: boolean;
  /** Why it is out (every predicate that failed), or `included` / `excluded` for a named exception. */
  readonly reasons: readonly EligibilityReason[];
  /** The named exception's reason, when one decided. */
  readonly note: string | null;
}

/** Whole months from `from` to `to` (0 when `to` is before `from`). */
export function wholeMonths(from: LocalDate, to: LocalDate): number {
  if (to < from) return 0;
  const a = LocalDate.parts(from);
  const b = LocalDate.parts(to);
  let months = (b.year - a.year) * 12 + (b.month - a.month);
  if (b.day < a.day) months -= 1;
  return Math.max(0, months);
}

/** Evaluates one relationship against the rules, for a review whose scope is `scope` and that takes effect on `effectiveDate`. */
export function evaluateEligibility(
  rules: EligibilityRules,
  facts: CandidateFacts,
  context: { readonly scope: readonly Id[]; readonly effectiveDate: LocalDate },
): EligibilityAnswer {
  const id = facts.relationshipId;
  if (!context.scope.includes(facts.legalEntityId)) return { relationshipId: id, eligible: false, reasons: ['legal_entity'], note: null };
  const excluded = rules.excludes.find(item => item.relationshipId === id);
  if (excluded) return { relationshipId: id, eligible: false, reasons: ['excluded'], note: excluded.reason };
  const included = rules.includes.find(item => item.relationshipId === id);
  if (included) return { relationshipId: id, eligible: true, reasons: ['included'], note: included.reason };
  const reasons: EligibilityReason[] = [];
  if (!(rules.kinds as readonly string[]).includes(facts.kind)) reasons.push('kind');
  if (rules.legalEntityIds.length > 0 && !rules.legalEntityIds.includes(facts.legalEntityId)) reasons.push('legal_entity');
  if (rules.establishmentIds.length > 0 && (facts.establishmentId === null || !rules.establishmentIds.includes(facts.establishmentId))) reasons.push('establishment');
  if (rules.unitIds.length > 0 && !facts.unitLine.some(unit => rules.unitIds.includes(unit))) reasons.push('unit');
  if (rules.hiredOnOrBefore !== null && facts.start > rules.hiredOnOrBefore) reasons.push('hired_after_cutoff');
  if (rules.minimumTenureMonths !== null && wholeMonths(facts.serviceFrom, context.effectiveDate) < rules.minimumTenureMonths) reasons.push('tenure');
  if (facts.end !== null && facts.end < context.effectiveDate) reasons.push('ended');
  return { relationshipId: id, eligible: reasons.length === 0, reasons, note: null };
}

/**
 * The share of the review period a relationship served: whole months of service inside
 * `[period.from, period.to]` over the period's whole months, four places, at most 1.
 */
export function prorationOf(facts: Pick<CandidateFacts, 'start' | 'end'>, period: { readonly from: LocalDate; readonly to: LocalDate }): string {
  const total = wholeMonths(period.from, LocalDate.addDays(period.to, 1));
  if (total <= 0) return '1.0000';
  const from = LocalDate.max(facts.start, period.from);
  const to = facts.end === null ? period.to : LocalDate.min(facts.end, period.to);
  if (to < from) return '0.0000';
  const served = Math.min(total, wholeMonths(from, LocalDate.addDays(to, 1)));
  return (Math.round((served / total) * 10000) / 10000).toFixed(4);
}

/** Checks the rules' shape beyond types: the reason of each exception and the tenure. Returns the first problem's field, or `null`. */
export function eligibilityProblem(rules: EligibilityRules): { readonly rule: string; readonly field: readonly string[] } | null {
  if (rules.kinds.length === 0) return { rule: 'kinds_required', field: ['eligibility', 'kinds'] };
  if (rules.minimumTenureMonths !== null && (!Number.isInteger(rules.minimumTenureMonths) || rules.minimumTenureMonths < 0 || rules.minimumTenureMonths > 600)) {
    return { rule: 'tenure_months', field: ['eligibility', 'minimumTenureMonths'] };
  }
  for (const [index, item] of rules.includes.entries()) if (item.reason.trim() === '') return { rule: 'reason_required', field: ['eligibility', 'includes', String(index), 'reason'] };
  for (const [index, item] of rules.excludes.entries()) if (item.reason.trim() === '') return { rule: 'reason_required', field: ['eligibility', 'excludes', String(index), 'reason'] };
  const both = rules.includes.find(item => rules.excludes.some(other => other.relationshipId === item.relationshipId));
  if (both) return { rule: 'included_and_excluded', field: ['eligibility', 'excludes'] };
  return null;
}
