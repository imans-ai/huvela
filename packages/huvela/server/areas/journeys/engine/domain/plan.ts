/**
 * What a resolved Journey becomes in the `tasks` kernel, and what moving a Reference Date or
 * cancelling does to it (ADR 0080), pure:
 *
 * - `taskItemOf(item)`: one Journey Item as one Task: a Journey Role becomes a process participant,
 *   a due rule a calendar rule on a named anchor or after another item (business days on the
 *   `labour` day kind), a Journey Action the evidence kind `record` of the action's key, and an
 *   action nobody provides a confirmation.
 * - `checkDateChange(kind, current, changes)`: the Reference Dates that really change, refusing a
 *   name the kind does not have or the Journey was opened without.
 * - `classifyMoves(moves, items, today)`: the Tasks that move with their class, and the deadlines
 *   already missed or missed by the move, so a postponement never hides a missed deadline.
 * - `reversalPlan(items)`: on cancellation, the open Tasks to cancel, the completed Journey Actions
 *   to ask to reverse, and the completed manual items HR reviews.
 * - `needsReversalTask(outcome)`: whether a reversal answer leaves work for a person.
 */
import type { EvidenceRequirement, OwnerRule, TaskDue, TaskItemDefinition, TaskState } from '../../../../kernel/tasks';
import { LocalDate } from '../../../../kernel/time';
import {
  type Completion, type DueRule, type ItemClass, type ItemOrigin, type ItemOwner, type JourneyKind, REFERENCE_DATES, type ReversalOutcome,
} from './model';
import type { ResolvedItem } from '../resolve';

/** The owner rule of a Journey Item in the tasks kernel's vocabulary. */
export function ownerRuleOf(owner: ItemOwner): OwnerRule {
  switch (owner.kind) {
    case 'role':
      return { kind: 'participant', role: owner.role };
    case 'line_manager':
      return { kind: 'line_manager', level: owner.level };
    case 'unit_head':
      return { kind: 'unit_head' };
    case 'profile_holders':
      return { kind: 'profile_holders', profile: owner.profile };
  }
}

/** A due rule as the tasks kernel counts it. */
export function taskDueOf(due: DueRule): TaskDue {
  const unit = due.unit === 'business' ? { unit: 'business_days' as const, dayKind: 'labour' as const } : { unit: 'calendar_days' as const };
  if (due.kind === 'after_item') return { afterItem: due.item, rule: { kind: 'relative', amount: due.offset, direction: 'after', ...unit } };
  return { anchor: due.reference, rule: { kind: 'relative', amount: due.offset, direction: due.direction, ...unit } };
}

/** What completes the Task: the evidence kind `record` of the action's key for a provided Journey Action. */
export function evidenceOf(completion: Completion, actionSupported: boolean): EvidenceRequirement {
  switch (completion.kind) {
    case 'confirmation':
      return { kind: 'confirmation' };
    case 'document':
      return { kind: 'document', documentType: completion.documentType };
    case 'acceptance':
      return { kind: 'acceptance' };
    case 'questionnaire':
      return { kind: 'questionnaire' };
    case 'action':
      return actionSupported ? { kind: 'record', recordKind: completion.action } : { kind: 'confirmation' };
  }
}

/** One resolved item as the Task the kernel opens for it. */
export function taskItemOf(item: ResolvedItem): TaskItemDefinition {
  return {
    key: item.key,
    title: item.title,
    titleKey: item.titleKey ?? null,
    description: item.description ?? null,
    owner: ownerRuleOf(item.owner),
    due: item.due ? taskDueOf(item.due) : null,
    // A statutory action without a provider must not become a checkbox.
    evidence: item.class === 'statutory' && item.completion.kind === 'action' && !item.actionSupported
      ? { kind: 'record', recordKind: 'journeys.unavailable_action' }
      : evidenceOf(item.completion, item.actionSupported),
    dependsOn: item.dependsOn,
  };
}

/** Why a date change is refused. */
export type DateChangeProblem = 'unknown_reference' | 'reference_not_set' | 'nothing_changes';

/**
 * The Reference Dates that change: names of the kind the Journey already has (its Checklist's
 * anchors; a date it was opened without cannot be added later). Returns the dates after the
 * change and the names that changed.
 */
export function checkDateChange(
  kind: JourneyKind,
  current: Readonly<Record<string, LocalDate>>,
  changes: Readonly<Record<string, LocalDate>>,
): { readonly dates: Record<string, LocalDate>; readonly changed: readonly string[] } | { readonly problem: DateChangeProblem; readonly reference?: string } {
  const changed: string[] = [];
  for (const [name, value] of Object.entries(changes)) {
    if (!REFERENCE_DATES[kind].includes(name)) return { problem: 'unknown_reference', reference: name };
    const before = current[name];
    if (before === undefined) return { problem: 'reference_not_set', reference: name };
    if (before !== value) changed.push(name);
  }
  if (changed.length === 0) return { problem: 'nothing_changes' };
  return { dates: { ...current, ...changes }, changed };
}

/** A Task the date change moves, as the preview shows it. */
export interface ItemMove {
  readonly key: string;
  readonly class: ItemClass;
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /** Its deadline had already passed before the change. */
  readonly alreadyMissed: boolean;
  /** Its new deadline is already past. */
  readonly missedAfter: boolean;
}

/** The moves with their item's class and what was or will be missed, statutory first. */
export function classifyMoves(
  moves: readonly { readonly key: string; readonly from: LocalDate | null; readonly to: LocalDate | null }[],
  items: readonly { readonly key: string; readonly class: ItemClass }[],
  today: LocalDate,
): ItemMove[] {
  const classOf = new Map(items.map(item => [item.key, item.class]));
  const result = moves.map((move): ItemMove => ({
    key: move.key,
    class: classOf.get(move.key) ?? 'operational',
    from: move.from,
    to: move.to,
    alreadyMissed: move.from !== null && LocalDate.compare(move.from, today) < 0,
    missedAfter: move.to !== null && LocalDate.compare(move.to, today) < 0,
  }));
  return [...result.filter(move => move.class === 'statutory'), ...result.filter(move => move.class !== 'statutory')];
}

/** An item as cancellation reads it. */
export interface ItemToReverse {
  readonly key: string;
  readonly state: TaskState;
  readonly origin: ItemOrigin;
  readonly actionKey: string | null;
  readonly actionRef: string | null;
}

export interface ReversalPlan {
  /** Open Tasks: cancelled with the Journey. */
  readonly cancel: readonly string[];
  /** Completed (or started) Journey Actions: their owner is asked to reverse them. */
  readonly reverse: readonly { readonly key: string; readonly actionKey: string; readonly ref: string }[];
  /** Completed manual items: HR reviews them in a reversal Task. */
  readonly review: readonly string[];
}

/**
 * What cancelling does to each item: an open Task is cancelled; a Journey Action that was started
 * is asked to reverse, whether its Task is done or still open (its owner may have work in a queue);
 * a done manual Task goes to HR as a review. Waived and cancelled Tasks, reversal Tasks and ad hoc
 * Tasks never done are left as they are.
 */
export function reversalPlan(items: readonly ItemToReverse[]): ReversalPlan {
  const cancel: string[] = [];
  const reverse: { key: string; actionKey: string; ref: string }[] = [];
  const review: string[] = [];
  for (const item of items) {
    if (item.origin === 'reversal') continue;
    if (item.state === 'open') cancel.push(item.key);
    if (item.actionKey && item.actionRef && (item.state === 'open' || item.state === 'done')) {
      reverse.push({ key: item.key, actionKey: item.actionKey, ref: item.actionRef });
    }
    else if (item.state === 'done' && !item.actionKey) {
      review.push(item.key);
    }
  }
  return { cancel, reverse, review };
}

/** Whether a reversal answer leaves work for a person: a reversal Task. */
export const needsReversalTask = (outcome: ReversalOutcome): boolean => outcome === 'needs_human' || outcome === 'review';
