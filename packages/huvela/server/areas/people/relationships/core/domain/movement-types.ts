/**
 * The Movement type table (ADR 0015 item 2). Pure.
 *
 * Each type declares the fact groups it must change (M) and may change (m). A group counts only
 * when it is registered (other areas register base pay and the work schedule) and, for a "must",
 * when the relationship's traits call for it (a pay group is not required of a relationship off
 * payroll). Reason classes name why; the type names what changes.
 */
import type { RelationshipTraits } from './traits';

export const MOVEMENT_TYPES = ['hire', 'job_change', 'transfer', 'pay_change', 'reporting_change', 'contract_change', 'termination', 'reinstatement'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/**
 * The Movement lifecycle (ADR 0015 item 3). `stale`: the rows it was based on changed before it was
 * applied. `authorized`: decided by its Movement Authority and applied later, at release (ADR 0082,
 * ADR 0175).
 */
export const MOVEMENT_STATES = ['draft', 'pending', 'authorized', 'applied', 'rejected', 'withdrawn', 'cancelled', 'stale'] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

/**
 * Why a Movement is made; the pack adds its termination reasons as items of the Catalog.
 * `collective_adjustment` (a Collective Agreement's readjustment, applied by `pay`; ADR 0170),
 * `equity` and `retention` are pay reasons.
 */
export const REASON_CLASSES = [
  'promotion',
  'lateral',
  'demotion',
  'reorganization',
  'merit',
  'adjustment',
  'extension',
  'conversion',
  'collective_adjustment',
  'equity',
  'retention',
] as const;
export type ReasonClass = (typeof REASON_CLASSES)[number];

/**
 * A Movement's reason as a fact group's validation sees it: the Catalog code, its class (`null`
 * for an Organization's own item) and whether the pack serving the Legal Entity lets a later
 * Collective Adjustment offset an increase made for it (`compensable_at_data_base`).
 */
export interface MovementReason {
  readonly code: string;
  readonly reasonClass: ReasonClass | null;
  readonly compensableAtDataBase: boolean;
}

/** The core fact groups, by code. Base pay and schedule belong to other areas. */
export const CORE_FACT_GROUPS = ['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line'] as const;

interface TypeRow {
  readonly must: readonly string[];
  readonly may: readonly string[];
}

/**
   * The fact groups of each Movement type, row by row. `base_pay` and `worktime.arrangement` are
   * the codes other areas register under; `pay_placement` is compensation's Pay Placement, which
 * a hire, a job change, a pay change and a transfer may carry; `pay.recurring` is pay's contractual
 * Recurring Pay Elements (changed by `pay_change`, `job_change` and `hire`).
 */
export const MOVEMENT_TYPE_TABLE: Readonly<Record<MovementType, TypeRow>> = {
  hire: { must: ['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'base_pay', 'worktime.arrangement'], may: ['pay_placement', 'pay.recurring'] },
  job_change: { must: ['assignment'], may: ['contract_terms', 'work_setting', 'cost_allocation', 'reporting_line', 'base_pay', 'pay_placement', 'pay.recurring'] },
  transfer: { must: [], may: ['work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'worktime.arrangement', 'pay_placement'] },
  pay_change: { must: ['base_pay'], may: ['pay_placement', 'pay.recurring'] },
  reporting_change: { must: ['reporting_line'], may: [] },
  contract_change: { must: ['contract_terms'], may: ['work_setting', 'base_pay', 'worktime.arrangement'] },
  termination: { must: ['status'], may: [] },
  reinstatement: { must: ['status'], may: [] },
};

/** What the table needs to know about the registered groups. */
export interface RegisteredGroup {
  readonly code: string;
  /** Whether the relationship's traits call for the group; default: always. */
  readonly calledFor?: (traits: RelationshipTraits) => boolean;
}

/** The groups a Movement of `type` must carry for a relationship with these traits. */
export function requiredGroups(type: MovementType, registered: readonly RegisteredGroup[], traits: RelationshipTraits): string[] {
  const byCode = new Map(registered.map(group => [group.code, group]));
  return MOVEMENT_TYPE_TABLE[type].must.filter((code) => {
    const group = byCode.get(code);
    return group !== undefined && (group.calledFor?.(traits) ?? true);
  });
}

/** The groups a Movement of `type` may carry at all (must or may, registered). */
export function allowedGroups(type: MovementType, registered: readonly RegisteredGroup[]): string[] {
  const codes = new Set(registered.map(group => group.code));
  const row = MOVEMENT_TYPE_TABLE[type];
  return [...row.must, ...row.may].filter(code => codes.has(code));
}

/** The reason class of a reason code: the starter items are named after their class; any other code has none. */
export function reasonClassOf(code: string | null): ReasonClass | null {
  return code !== null && (REASON_CLASSES as readonly string[]).includes(code) ? code as ReasonClass : null;
}

/** The reason of a code, with the classes the serving pack marks compensable at the data-base; `null` without a code. */
export function reasonOf(code: string | null, compensable: readonly ReasonClass[]): MovementReason | null {
  if (code === null) return null;
  const reasonClass = reasonClassOf(code);
  return { code, reasonClass, compensableAtDataBase: reasonClass !== null && compensable.includes(reasonClass) };
}

/**
 * The record of another area a Movement was proposed from: the area's module folder (`journeys`,
 * `compensation`) and its own reference (an Offboarding Case's id). Fixed when the Movement is
 * created; the guards of its type read it.
 */
export interface MovementOrigin {
  readonly area: string;
  readonly ref: string;
}

/** How a relationship ends: the Offboarding Case's Modality. */
export const TERMINATION_MODALITIES = [
  'resignation', 'dismissal', 'dismissal_for_cause', 'mutual_agreement', 'end_of_term', 'early_term_break', 'death', 'engagement_end',
] as const;
export type TerminationModality = (typeof TERMINATION_MODALITIES)[number];

/** Who started the ending. */
export const TERMINATION_INITIATORS = ['worker', 'line_manager', 'hr', 'trial_review', 'term_end'] as const;
export type TerminationInitiator = (typeof TERMINATION_INITIATORS)[number];

/**
 * The strongest outcome of the Dismissal Assessment: `none` when no source found a protected
 * situation, else the pack's strongest classification of a finding (`warn` < `review` < `block`);
 * `unknown` when no current assessment was given. Missing information is never clear.
 */
export const PROTECTION_OUTCOMES = ['none', 'warn', 'review', 'block', 'unknown'] as const;
export type ProtectionOutcome = (typeof PROTECTION_OUTCOMES)[number];

/** The facts a termination's Request Type exports for route conditions (item 6). */
export interface TerminationFacts {
  readonly modality: TerminationModality | null;
  readonly initiator: TerminationInitiator | null;
  readonly protection: ProtectionOutcome;
}

/** The Modality a starter termination reason names without doubt; the other reasons name none. */
const MODALITY_OF_REASON: Readonly<Record<string, TerminationModality>> = {
  resignation: 'resignation',
  dismissal_without_cause: 'dismissal',
  dismissal_for_cause: 'dismissal_for_cause',
  mutual_agreement: 'mutual_agreement',
  end_of_term: 'end_of_term',
  death: 'death',
};

/** The first termination fact a caller gave outside its list, or `null` when every one given is known. */
export function unknownTerminationFact(given: { readonly modality?: string | null; readonly initiator?: string | null; readonly protection?: string | null }): 'modality' | 'initiator' | 'protection' | null {
  if (given.modality != null && !(TERMINATION_MODALITIES as readonly string[]).includes(given.modality)) return 'modality';
  if (given.initiator != null && !(TERMINATION_INITIATORS as readonly string[]).includes(given.initiator)) return 'initiator';
  if (given.protection != null && !(PROTECTION_OUTCOMES as readonly string[]).includes(given.protection)) return 'protection';
  return null;
}

/**
 * A termination's facts from what its caller gave (the Offboarding Case gives all three): a
 * Modality not given is the one its reason names, if any; an initiator not given is unknown
 * (`null`); a protection not given is `unknown`.
 */
export function terminationFacts(
  given: { readonly modality?: TerminationModality | null; readonly initiator?: TerminationInitiator | null; readonly protection?: ProtectionOutcome | null },
  reasonCode: string | null,
): TerminationFacts {
  return {
    modality: given.modality ?? (reasonCode !== null ? MODALITY_OF_REASON[reasonCode] ?? null : null),
    initiator: given.initiator ?? null,
    protection: given.protection ?? 'unknown',
  };
}
