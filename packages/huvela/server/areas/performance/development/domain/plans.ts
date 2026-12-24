/**
 * The pure rules of Development Plans: the states of a plan, an objective and an action; which plan
 * states a change is allowed in; who acts first on a drafted plan; progress in words ("4 of 7 done,
 * 2 overdue"); the objectives a released result proposes from its competency gaps. No database, no
 * clock: the caller passes the dates.
 */
import { LocalDate } from '../../../../kernel/time';

export const PLAN_STATES = ['draft', 'active', 'completed', 'cancelled'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

/** Who drafted a plan: the Person themself (active at once) or their manager (active when accepted). */
export const DRAFTERS = ['person', 'manager'] as const;
export type Drafter = (typeof DRAFTERS)[number];

/** Why a plan was cancelled: by a person, or because the Person's last relationship ended. */
export const CANCEL_REASONS = ['cancelled_by_person', 'cancelled_by_manager', 'relationship_ended'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const OBJECTIVE_KINDS = ['competency', 'text', 'reference'] as const;
export type ObjectiveKind = (typeof OBJECTIVE_KINDS)[number];

export const OBJECTIVE_STATES = ['open', 'met', 'dropped'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export const ACTION_STATES = ['not_started', 'in_progress', 'done', 'cancelled'] as const;
export type ActionState = (typeof ACTION_STATES)[number];

/** The 70-20-10 tag of an action. */
export const ACTION_TAGS = ['experience', 'social', 'formal'] as const;
export type ActionTag = (typeof ACTION_TAGS)[number];

/**
 * Who owns an action: the Person, `manager` (whoever manages the Person now, resolved at every
 * read and write, never stored as a Person) or a named mentor.
 */
export const OWNER_KINDS = ['person', 'manager', 'mentor'] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];

/**
 * The action kinds every Organization has. `course` and `certification` are a text and a link;
 * `learning` contributes kinds of its own (`learning.course`, `learning.certification`) whose
 * status is derived.
 */
export const SHIPPED_ACTION_KINDS = ['practice', 'mentoring', 'reading', 'project', 'certification', 'course', 'other'] as const;
export type ShippedActionKind = (typeof SHIPPED_ACTION_KINDS)[number];

/** Whether a kind code is one of the shipped kinds. */
export function isShippedKind(kind: string): kind is ShippedActionKind {
  return (SHIPPED_ACTION_KINDS as readonly string[]).includes(kind);
}

/** The plan states its objectives and actions may be changed in. */
export function editable(state: PlanState): boolean {
  return state === 'draft' || state === 'active';
}

/**
 * Who may change a plan's content in its state: while a manager's draft waits for acceptance only
 * the manager edits it (the Person accepts it as drafted); an active plan is edited by both.
 */
export function mayEdit(state: PlanState, drafter: Drafter, side: 'person' | 'manager'): boolean {
  if (state === 'active') return true;
  if (state === 'draft') return side === drafter;
  return false;
}

/** The state a plan starts in: the Person's own plan is active at once, a manager's waits for acceptance. */
export function startsAs(drafter: Drafter): PlanState {
  return drafter === 'person' ? 'active' : 'draft';
}

export interface ProgressInput {
  readonly state: ActionState;
  readonly dueOn: LocalDate | null;
}

/** Progress in words: actions done of those not cancelled, and those overdue (no percentage). */
export interface Progress {
  readonly done: number;
  readonly total: number;
  readonly overdue: number;
}

/** Whether an action is overdue on a day: due before it and neither done nor cancelled. */
export function isOverdue(action: ProgressInput, on: LocalDate): boolean {
  return action.dueOn !== null && action.state !== 'done' && action.state !== 'cancelled' && LocalDate.compare(action.dueOn, on) < 0;
}

export function progressOf(actions: readonly ProgressInput[], on: LocalDate): Progress {
  const counted = actions.filter(action => action.state !== 'cancelled');
  return {
    done: counted.filter(action => action.state === 'done').length,
    total: counted.length,
    overdue: counted.filter(action => isOverdue(action, on)).length,
  };
}

/** One competency of a Person's standing, as `competencies.standing` returns it. */
export interface StandingInput {
  readonly competencyId: string;
  readonly expectedLevel: number | null;
  readonly gap: number | null;
  /** The source of the latest assessed level. */
  readonly source: { readonly kind: string; readonly id: string } | null;
}

export interface ProposedGap {
  readonly competencyId: string;
  readonly targetLevel: number;
}

/**
 * The objectives a released review proposes ("Add to my plan"): one per competency whose latest
 * assessed level came from that review and is below the expected level, the expected level as the
 * target; none for a competency already an open objective of the plan.
 */
export function gapsOf(entries: readonly StandingInput[], reviewId: string, alreadyOpen: ReadonlySet<string>): ProposedGap[] {
  return entries.flatMap((entry) => {
    if (entry.expectedLevel === null || entry.gap === null || entry.gap >= 0) return [];
    if (entry.source?.kind !== 'review_result' || entry.source.id !== reviewId) return [];
    if (alreadyOpen.has(entry.competencyId)) return [];
    return [{ competencyId: entry.competencyId, targetLevel: entry.expectedLevel }];
  });
}
