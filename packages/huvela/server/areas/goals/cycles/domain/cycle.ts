/**
 * The Goal Cycle's rules: its settings and their defaults, the checks on its dates, and the phase
 * read from them. Pure.
 *
 * Phases are read from the dates: `planning` until the plan lock, `execution` until closing opens,
 * `closing` from `closingOpensOn`; `closed` only once `closeCycle` set the state.
 */
import { LocalDate } from '../../../../kernel/time';

export const CYCLE_SCOPES = ['organization', 'org_unit', 'legal_entity'] as const;
export type CycleScopeKind = (typeof CYCLE_SCOPES)[number];

export const CYCLE_STATES = ['open', 'closed'] as const;
export type CycleState = (typeof CYCLE_STATES)[number];

export const CYCLE_PHASES = ['planning', 'execution', 'closing', 'closed'] as const;
export type CyclePhase = (typeof CYCLE_PHASES)[number];

export const APPROVAL_MODES = ['none', 'on_activation', 'on_activation_and_change'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const UPDATE_CADENCES = ['weekly', 'biweekly', 'monthly', 'none'] as const;
export type UpdateCadence = (typeof UPDATE_CADENCES)[number];

export const SECOND_ASSESSMENTS = ['required', 'optional'] as const;
export type SecondAssessment = (typeof SECOND_ASSESSMENTS)[number];

export const PERSON_VISIBILITIES = ['restricted', 'organization'] as const;
export type PersonVisibilityDefault = (typeof PERSON_VISIBILITIES)[number];

export const LATE_GOALS = ['allow', 'steward_only'] as const;
export type LateGoals = (typeof LATE_GOALS)[number];

/** The settings of a cycle. */
export interface CycleSettings {
  readonly approval: ApprovalMode;
  readonly goalWeights: boolean;
  readonly updateCadence: UpdateCadence;
  readonly graceDays: number;
  readonly notifyManagerOfStale: boolean;
  readonly secondAssessment: SecondAssessment;
  readonly managerDeclaresStatus: boolean;
  readonly personGoalVisibility: PersonVisibilityDefault;
  readonly lateGoals: LateGoals;
  /** The relationship that reviews Organization goals at closing, or none. */
  readonly organizationReviewerRelationshipId: string | null;
}

export const DEFAULT_SETTINGS: CycleSettings = {
  approval: 'none',
  goalWeights: false,
  updateCadence: 'biweekly',
  graceDays: 3,
  notifyManagerOfStale: false,
  secondAssessment: 'required',
  managerDeclaresStatus: false,
  personGoalVisibility: 'restricted',
  lateGoals: 'allow',
  organizationReviewerRelationshipId: null,
};

/** The longest grace period after an update slot, in days. */
export const MAX_GRACE_DAYS = 30;

/** A code: lower-case letters, digits, `-` and `_`, starting with a letter or digit. */
const CODE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export interface CycleDates {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly planLockOn: LocalDate;
  readonly closingOpensOn: LocalDate;
}

export interface CycleProblem {
  readonly field: string;
  readonly rule: string;
}

/** What is wrong with a cycle's code, name, dates and settings; empty when nothing is. */
export function cycleProblems(input: CycleDates & { readonly code: string; readonly name: string; readonly settings: CycleSettings }): CycleProblem[] {
  const problems: CycleProblem[] = [];
  if (!CODE.test(input.code)) problems.push({ field: 'code', rule: 'cycle_code' });
  const name = input.name.trim();
  if (name.length === 0 || name.length > 120) problems.push({ field: 'name', rule: 'cycle_name' });
  if (!LocalDate.isBefore(input.startsOn, input.endsOn)) problems.push({ field: 'endsOn', rule: 'cycle_ends_before_start' });
  else {
    if (LocalDate.isBefore(input.planLockOn, input.startsOn) || LocalDate.isAfter(input.planLockOn, input.endsOn)) {
      problems.push({ field: 'planLockOn', rule: 'plan_lock_outside_cycle' });
    }
    if (LocalDate.isBefore(input.closingOpensOn, input.planLockOn) || LocalDate.isAfter(input.closingOpensOn, input.endsOn)) {
      problems.push({ field: 'closingOpensOn', rule: 'closing_before_lock' });
    }
  }
  const grace = input.settings.graceDays;
  if (!Number.isSafeInteger(grace) || grace < 0 || grace > MAX_GRACE_DAYS) problems.push({ field: 'settings.graceDays', rule: 'grace_days' });
  return problems;
}

/** Whether a parent cycle contains a child in time (containment only: nothing rolls up). */
export function contains(parent: Pick<CycleDates, 'startsOn' | 'endsOn'>, child: Pick<CycleDates, 'startsOn' | 'endsOn'>): boolean {
  return !LocalDate.isBefore(child.startsOn, parent.startsOn) && !LocalDate.isAfter(child.endsOn, parent.endsOn);
}

/** The phase of a cycle on a date. */
export function phaseOn(cycle: CycleDates & { readonly state: CycleState }, date: LocalDate): CyclePhase {
  if (cycle.state === 'closed') return 'closed';
  if (LocalDate.isBefore(date, cycle.planLockOn)) return 'planning';
  if (LocalDate.isBefore(date, cycle.closingOpensOn)) return 'execution';
  return 'closing';
}

/** Whether a goal's own dates fall inside its cycle. */
export function insideCycle(cycle: Pick<CycleDates, 'startsOn' | 'endsOn'>, dates: { readonly startsOn: LocalDate; readonly dueOn: LocalDate }): boolean {
  return contains(cycle, { startsOn: dates.startsOn, endsOn: dates.dueOn });
}
