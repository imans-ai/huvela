/**
 * The terms of a Hiring Requisition and what is material in an amendment (ADR 0070). A material
 * amendment is a new revision that restarts approval: more Slots, a change of Job, Legal Entity,
 * Establishment, unit, kind or Cost Centre, a higher budget ceiling (or one in another currency or
 * pay period, which cannot be compared), a later validity or a change of the standing flag. Fewer
 * Slots, the texts and the hiring manager are not material.
 *
 * The unit is treated as material because it moves the requisition to another head's units and so
 * to other approvers.
 */
import type { Id } from '../../../../kernel/ids';
import { Money } from '../../../../kernel/quantities';
import { LocalDate } from '../../../../kernel/time';

export const REQUISITION_KINDS = ['new', 'replacement'] as const;
export type RequisitionKind = (typeof REQUISITION_KINDS)[number];

export const PAY_PERIODS = ['hour', 'month', 'year'] as const;
export type PayPeriod = (typeof PAY_PERIODS)[number];

/** The terms a revision fixes. */
export interface RequisitionTerms {
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly kind: RequisitionKind;
  readonly costCentreId: Id | null;
  readonly slots: number;
  /** Decimal strings in `currency` per `payPeriod`; `null`: no bound. */
  readonly budgetMin: string | null;
  readonly budgetMax: string | null;
  readonly currency: string | null;
  readonly payPeriod: PayPeriod | null;
  readonly standing: boolean;
  /** The last day the requisition may be used; `null`: no end. */
  readonly validUntil: LocalDate | null;
}

export const MATERIAL_CHANGES = [
  'slots_added',
  'legal_entity',
  'establishment',
  'unit',
  'job',
  'kind',
  'cost_centre',
  'budget_ceiling',
  'validity',
  'standing',
] as const;
export type MaterialChange = (typeof MATERIAL_CHANGES)[number];

/** Whether the budget ceiling rose: removed, raised, or moved to another currency or pay period. */
function ceilingRose(before: RequisitionTerms, after: RequisitionTerms): boolean {
  if (after.budgetMax === null) return before.budgetMax !== null;
  if (before.budgetMax === null) return false;
  if (before.currency !== after.currency || before.payPeriod !== after.payPeriod || after.currency === null) return true;
  return Money.parse(after.budgetMax, after.currency).compare(Money.parse(before.budgetMax, after.currency)) > 0;
}

/** Whether the validity was extended: an end removed, or a later end. */
function validityExtended(before: RequisitionTerms, after: RequisitionTerms): boolean {
  if (after.validUntil === null) return before.validUntil !== null;
  if (before.validUntil === null) return false;
  return LocalDate.isAfter(after.validUntil, before.validUntil);
}

/** The material changes from one revision's terms to the next, in a fixed order; none: the amendment needs no approval. */
export function materialChanges(before: RequisitionTerms, after: RequisitionTerms): MaterialChange[] {
  const changes: MaterialChange[] = [];
  if (after.slots > before.slots) changes.push('slots_added');
  if (after.legalEntityId !== before.legalEntityId) changes.push('legal_entity');
  if (after.establishmentId !== before.establishmentId) changes.push('establishment');
  if (after.unitId !== before.unitId) changes.push('unit');
  if (after.jobId !== before.jobId) changes.push('job');
  if (after.kind !== before.kind) changes.push('kind');
  if (after.costCentreId !== before.costCentreId) changes.push('cost_centre');
  if (ceilingRose(before, after)) changes.push('budget_ceiling');
  if (validityExtended(before, after)) changes.push('validity');
  if (after.standing !== before.standing) changes.push('standing');
  return changes;
}

export type BudgetProblem = 'budget_incomplete' | 'budget_invalid' | 'budget_inverted';

/**
 * A budget is either absent or a currency, a pay period and at least one bound, each a decimal
 * of that currency with the minimum not above the maximum.
 */
export function budgetProblem(terms: Pick<RequisitionTerms, 'budgetMin' | 'budgetMax' | 'currency' | 'payPeriod'>): BudgetProblem | null {
  const { budgetMin, budgetMax, currency, payPeriod } = terms;
  if (budgetMin === null && budgetMax === null && currency === null && payPeriod === null) return null;
  if (currency === null || payPeriod === null || (budgetMin === null && budgetMax === null)) return 'budget_incomplete';
  let min: Money | null;
  let max: Money | null;
  try {
    min = budgetMin === null ? null : Money.parse(budgetMin, currency);
    max = budgetMax === null ? null : Money.parse(budgetMax, currency);
  }
  catch {
    return 'budget_invalid';
  }
  if ((min && min.isNegative()) || (max && !max.isPositive())) return 'budget_invalid';
  if (min && max && min.compare(max) > 0) return 'budget_inverted';
  return null;
}

/**
 * Whether a standing requisition's terms hold together: a standing requisition has an end of
 * validity; the end is not before `today`.
 */
export function validityProblem(terms: Pick<RequisitionTerms, 'standing' | 'validUntil'>, today: LocalDate): 'valid_until_required' | 'valid_until_past' | null {
  if (terms.standing && terms.validUntil === null) return 'valid_until_required';
  if (terms.validUntil !== null && LocalDate.isBefore(terms.validUntil, today)) return 'valid_until_past';
  return null;
}
