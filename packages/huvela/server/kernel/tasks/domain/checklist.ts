/**
 * Task Templates and Checklists as data (ADR 0007): the items of a template, each with an owner
 * rule, a deadline relative to the anchor date, the evidence it requires and the items it waits
 * for; and the pure rules a Checklist follows once it has started.
 *
 * - `checkTemplate(definition, { anchors? })`: the problems that refuse a template version when it
 *   is published, or a resolved definition when a Checklist opens from it (keys, titles, owner
 *   rules, evidence, due rules naming an unknown anchor or item, unknown or circular dependencies).
 * - `planChecklist(definition, { anchor, anchors?, ownersOf, dueOf })`: the Tasks a definition
 *   produces for its anchors, in dependency order, with their owners (the item's rule, else the
 *   fallback) and due days. The caller resolves rules to people and deadlines to days; this decides
 *   which answer each Task gets.
 * - `resolveDue(due, anchors)`: the rule and the anchor day a due rule counts from; none for a rule
 *   that counts from another item, which is known only once that item is closed.
 * - `calendarDaysDue(rule, anchor)`: a relative calendar-day rule without a calendar.
 * - `waitingOn(task, tasks)`: the items a Task still waits for (a done, waived or cancelled one no
 *   longer holds it back).
 * - `isOverdue(task, now, zone)`: computed when read, on the Checklist's own time zone.
 * - `evidenceProblem(requirement, evidence)`: whether the evidence given is the kind required.
 *
 * Owners come from the approver vocabulary (line manager at level n, Unit Head, holders of an Access
 * Profile, a named person) plus the process participants the area names when it starts a Checklist
 * (`participant`: the newcomer, a buddy, the reviewers of a break-glass).
 */
import type { DataClass } from '../../access';
import type { DeadlineRule } from '../../calendar';
import type { Id } from '../../ids';
import { Instant, LocalDate, type TimeZone } from '../../time';

/** The closed vocabulary of owner rules. */
export const OWNER_RULE_KINDS = ['line_manager', 'unit_head', 'profile_holders', 'person', 'participant'] as const;
export type OwnerRuleKind = (typeof OWNER_RULE_KINDS)[number];

export type OwnerRule
  = | { readonly kind: 'line_manager'; readonly level: number }
    | { readonly kind: 'unit_head' }
    | { readonly kind: 'profile_holders'; readonly profile: string; readonly dataClass?: DataClass | null }
    | { readonly kind: 'person'; readonly personId: Id }
    | { readonly kind: 'participant'; readonly role: string };

/**
 * What completing a Task needs. A Task's "evidence" is what completes it, not an Evidence record
 * (ADR 0011). `record` is a record another module owns (a Delivery, a Work Access, a filing), of a
 * kind that module registered with `registerRecordEvidence` (ADR 0080).
 */
export const EVIDENCE_KINDS = ['none', 'confirmation', 'document', 'questionnaire', 'acceptance', 'record'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export type EvidenceRequirement
  = | { readonly kind: 'none' }
    | { readonly kind: 'confirmation' }
    | { readonly kind: 'document'; readonly documentType: string }
    | { readonly kind: 'questionnaire' }
    | { readonly kind: 'acceptance' }
    | { readonly kind: 'record'; readonly recordKind: string };

/**
 * The evidence given to complete a Task: a confirmation, or a reference the owning module answers
 * for (a Document or a document request, a Questionnaire admission, an Acceptance request, a record
 * of a registered kind).
 */
export type Evidence
  = | { readonly kind: 'none' }
    | { readonly kind: 'confirmation'; readonly confirmed: boolean; readonly note?: string | null }
    | { readonly kind: 'document'; readonly documentId?: Id | null; readonly requestId?: Id | null }
    | { readonly kind: 'questionnaire'; readonly admissionId: Id }
    | { readonly kind: 'acceptance'; readonly requestId: Id }
    | { readonly kind: 'record'; readonly recordKind: string; readonly ref: string };

/** The anchor a template's plain deadline rules count from: a template's Checklist has only this one. */
export const TEMPLATE_ANCHOR = 'anchor';

/**
 * When a Task is due: a calendar rule from the template's anchor (a template's items), from a named
 * anchor of the Checklist (`{ anchor: 'last_day_worked', rule }`), or from the day another item was
 * done or waived (`{ afterItem: 'check_in', rule }`).
 */
export type TaskDue
  = | DeadlineRule
    | { readonly anchor: string; readonly rule: DeadlineRule }
    | { readonly afterItem: string; readonly rule: DeadlineRule };

export interface TaskItemDefinition {
  /** Stable within the template: `welcome_kit`. */
  readonly key: string;
  /** The title as the administrator wrote it. */
  readonly title: string;
  /** A copy key that replaces the title, for templates in code. */
  readonly titleKey?: string | null;
  readonly description?: string | null;
  readonly owner: OwnerRule;
  /** The deadline: from the anchor, a named anchor or another item; none for a Task without one. */
  readonly due?: TaskDue | null;
  readonly evidence: EvidenceRequirement;
  /** The items that must be done first. */
  readonly dependsOn?: readonly string[];
}

export interface TaskTemplateDefinition {
  readonly items: readonly TaskItemDefinition[];
  /** Who owns an item whose rule resolves to nobody. */
  readonly fallback: OwnerRule;
}

/**
 * A definition an area resolved for one run (a Journey's items after its conditions), stored on the
 * Checklist it opens instead of a template version: its key (`journeys.onboarding`), its name and
 * its items.
 */
export interface ChecklistDefinition extends TaskTemplateDefinition {
  readonly key: string;
  readonly name: string;
  readonly nameKey?: string | null;
}

export interface TemplateProblem {
  readonly rule: string;
  readonly path: readonly (string | number)[];
}

/** Someone a Task is assigned to: a Person (followed through their link to a Host User) or a Host User. */
export interface Owner {
  readonly personId: Id | null;
  readonly userId: string | null;
}

const KEY = /^[a-z][a-z0-9_]*$/;
/** A registered record kind: `<module folder>.<snake_case>`. */
export const RECORD_KIND = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
export const MAX_ITEMS = 100;
const MAX_LEVEL = 5;

function ownerProblems(rule: OwnerRule, path: readonly (string | number)[]): TemplateProblem[] {
  switch (rule.kind) {
    case 'line_manager':
      return Number.isInteger(rule.level) && rule.level >= 1 && rule.level <= MAX_LEVEL ? [] : [{ rule: 'owner.level', path: [...path, 'level'] }];
    case 'profile_holders':
      return rule.profile.trim() ? [] : [{ rule: 'owner.profile_required', path: [...path, 'profile'] }];
    case 'participant':
      return KEY.test(rule.role) ? [] : [{ rule: 'owner.role', path: [...path, 'role'] }];
    case 'unit_head':
    case 'person':
      return [];
  }
}

function evidenceProblems(requirement: EvidenceRequirement, path: readonly (string | number)[]): TemplateProblem[] {
  if (!(EVIDENCE_KINDS as readonly string[]).includes(requirement.kind)) return [{ rule: 'evidence.kind', path: [...path, 'kind'] }];
  if (requirement.kind === 'document' && !requirement.documentType.trim()) return [{ rule: 'evidence.document_type_required', path: [...path, 'documentType'] }];
  if (requirement.kind === 'record' && !RECORD_KIND.test(requirement.recordKind)) return [{ rule: 'evidence.record_kind', path: [...path, 'recordKind'] }];
  return [];
}

/** Whether a due rule counts from a named anchor or from another item, rather than being a plain calendar rule. */
const isAnchored = (due: TaskDue): due is { readonly anchor: string; readonly rule: DeadlineRule } => !('kind' in due) && 'anchor' in due;
const isAfterItem = (due: TaskDue): due is { readonly afterItem: string; readonly rule: DeadlineRule } => !('kind' in due) && 'afterItem' in due;

/** The item a due rule counts from, if it counts from one. */
export function dueItemOf(due: TaskDue | null | undefined): string | null {
  return due && isAfterItem(due) ? due.afterItem : null;
}

/** The anchor a due rule counts from (`anchor` for a plain rule), if it counts from one. */
export function dueAnchorOf(due: TaskDue | null | undefined): string | null {
  if (!due || isAfterItem(due)) return null;
  return isAnchored(due) ? due.anchor : TEMPLATE_ANCHOR;
}

/** The calendar rule of a due rule. */
export function dueRuleOf(due: TaskDue): DeadlineRule {
  return 'kind' in due ? due : due.rule;
}

/**
 * The rule and the anchor day a due rule counts from; `null` for a rule that counts from another
 * item (known when that item is closed) or from an anchor the Checklist does not have.
 */
export function resolveDue(due: TaskDue, anchors: Readonly<Record<string, LocalDate>>): { readonly rule: DeadlineRule; readonly anchor: LocalDate } | null {
  const name = dueAnchorOf(due);
  const anchor = name === null ? undefined : anchors[name];
  return anchor === undefined ? null : { rule: dueRuleOf(due), anchor };
}

function dueProblems(item: TaskItemDefinition, anchors: readonly string[], path: readonly (string | number)[]): TemplateProblem[] {
  if (!item.due) return [];
  const anchor = dueAnchorOf(item.due);
  if (anchor !== null && !anchors.includes(anchor)) return [{ rule: 'item.unknown_anchor', path: [...path, 'due'] }];
  return dueItemOf(item.due) === item.key ? [{ rule: 'item.due_after_itself', path: [...path, 'due'] }] : [];
}

/**
 * The item keys in an order where every item comes after the items it waits for and the item its
 * due rule counts from; `null` when they wait in a circle.
 */
export function dependencyOrder(items: readonly (Pick<TaskItemDefinition, 'key' | 'dependsOn'> & { readonly due?: TaskDue | null })[]): string[] | null {
  const byKey = new Map(items.map(item => [item.key, item]));
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (key: string): boolean => {
    const seen = state.get(key);
    if (seen === 'done') return true;
    if (seen === 'visiting') return false;
    state.set(key, 'visiting');
    const item = byKey.get(key);
    const dueItem = dueItemOf(item?.due);
    for (const dependency of [...(item?.dependsOn ?? []), ...(dueItem ? [dueItem] : [])]) {
      if (byKey.has(dependency) && !visit(dependency)) return false;
    }
    state.set(key, 'done');
    order.push(key);
    return true;
  };
  for (const item of items) {
    if (!visit(item.key)) return null;
  }
  return order;
}

/**
 * The problems that refuse a template version or a resolved definition; empty when it may be used.
 * `anchors` names the anchors its due rules may count from: a template has only `anchor`.
 */
export function checkTemplate(definition: TaskTemplateDefinition, options: { readonly anchors?: readonly string[] } = {}): TemplateProblem[] {
  const anchors = options.anchors ?? [TEMPLATE_ANCHOR];
  const problems: TemplateProblem[] = [];
  if (definition.items.length === 0) problems.push({ rule: 'items_required', path: ['items'] });
  if (definition.items.length > MAX_ITEMS) problems.push({ rule: 'too_many_items', path: ['items'] });
  const keys = new Set<string>();
  definition.items.forEach((item, index) => {
    const path = ['items', index];
    if (!KEY.test(item.key)) problems.push({ rule: 'item.key', path: [...path, 'key'] });
    else if (keys.has(item.key)) problems.push({ rule: 'item.duplicate_key', path: [...path, 'key'] });
    keys.add(item.key);
    if (!item.title.trim() && !item.titleKey) problems.push({ rule: 'item.title_required', path: [...path, 'title'] });
    problems.push(...ownerProblems(item.owner, [...path, 'owner']), ...evidenceProblems(item.evidence, [...path, 'evidence']), ...dueProblems(item, anchors, path));
  });
  definition.items.forEach((item, index) => {
    (item.dependsOn ?? []).forEach((dependency, at) => {
      if (dependency === item.key) problems.push({ rule: 'item.depends_on_itself', path: ['items', index, 'dependsOn', at] });
      else if (!keys.has(dependency)) problems.push({ rule: 'item.unknown_dependency', path: ['items', index, 'dependsOn', at] });
    });
    const dueItem = dueItemOf(item.due);
    if (dueItem !== null && dueItem !== item.key && !keys.has(dueItem)) problems.push({ rule: 'item.unknown_due_item', path: ['items', index, 'due'] });
  });
  if (problems.length === 0 && dependencyOrder(definition.items) === null) problems.push({ rule: 'circular_dependency', path: ['items'] });
  problems.push(...ownerProblems(definition.fallback, ['fallback']));
  return problems;
}

/** One Task a version produces for an anchor. */
export interface PlannedTask {
  readonly key: string;
  /** The item's place in the template. */
  readonly position: number;
  readonly item: TaskItemDefinition;
  readonly owners: readonly Owner[];
  /** How the owners were found: the item's own rule, the template's fallback, or nobody yet. */
  readonly ownedVia: 'rule' | 'fallback' | 'none';
  readonly dueOn: LocalDate | null;
}

/** The owners without repeats: a Person once (with the Host User found for them, if any), a Host User known only as such once. */
export function distinctOwners(owners: readonly Owner[]): Owner[] {
  const byPerson = new Map<Id, Owner>();
  for (const owner of owners) {
    if (!owner.personId) continue;
    const known = byPerson.get(owner.personId);
    if (!known || (!known.userId && owner.userId)) byPerson.set(owner.personId, owner);
  }
  const usersOfPersons = new Set([...byPerson.values()].flatMap(owner => (owner.userId ? [owner.userId] : [])));
  const users = new Set<string>();
  for (const owner of owners) {
    if (!owner.personId && owner.userId && !usersOfPersons.has(owner.userId)) users.add(owner.userId);
  }
  return [...byPerson.values(), ...[...users].map(userId => ({ personId: null, userId }))];
}

/**
 * The Tasks of a definition for its anchors, in dependency order. `ownersOf` answers who a rule
 * resolves to and `dueOf` the day a deadline rule gives from an anchor day (`null` when it cannot be
 * known). `anchors` are the named anchor days; a template's only one is `anchor`. A Task due after
 * another item has no due day yet.
 */
export function planChecklist(
  definition: TaskTemplateDefinition,
  input: {
    readonly anchor: LocalDate;
    readonly anchors?: Readonly<Record<string, LocalDate>>;
    readonly ownersOf: (rule: OwnerRule) => readonly Owner[];
    readonly dueOf: (rule: DeadlineRule, anchor: LocalDate) => LocalDate | null;
  },
): PlannedTask[] {
  const anchors = input.anchors ?? { [TEMPLATE_ANCHOR]: input.anchor };
  const order = dependencyOrder(definition.items);
  if (!order) throw new TypeError('A template whose items wait in a circle cannot be planned');
  const fallback = distinctOwners(input.ownersOf(definition.fallback));
  return order.map((key) => {
    const position = definition.items.findIndex(item => item.key === key);
    const item = definition.items[position]!;
    const own = distinctOwners(input.ownersOf(item.owner));
    const owners = own.length > 0 ? own : fallback;
    const due = item.due ? resolveDue(item.due, anchors) : null;
    return {
      key,
      position,
      item,
      owners,
      ownedVia: own.length > 0 ? 'rule' : fallback.length > 0 ? 'fallback' : 'none',
      dueOn: due ? input.dueOf(due.rule, due.anchor) : null,
    };
  });
}

/** A relative calendar-day rule counted from the anchor without a calendar (no shift); `null` for any other rule. */
export function calendarDaysDue(rule: DeadlineRule, anchor: LocalDate): LocalDate | null {
  if (rule.kind !== 'relative' || rule.unit !== 'calendar_days' || (rule.shift && rule.shift !== 'none')) return null;
  return LocalDate.addDays(anchor, rule.direction === 'after' ? rule.amount : -rule.amount);
}

/**
 * The states of a Task: open, then done (with its evidence), waived (decided not to be done, with a
 * reason class and a note) or cancelled (no longer needed, with a reason). A Task of a cancelled
 * Checklist is cancelled. A waived Task is not a done Task.
 */
export const TASK_STATES = ['open', 'done', 'waived', 'cancelled'] as const;
export type TaskState = (typeof TASK_STATES)[number];

/** Why a Task is waived (ADR 0080). */
export const WAIVER_REASON_CLASSES = ['not_applicable', 'held_outside', 'superseded', 'exception'] as const;
export type WaiverReasonClass = (typeof WAIVER_REASON_CLASSES)[number];

/** Whether a Task was planned when its Checklist opened, or added to it later (`addTasks`). */
export const TASK_ORIGINS = ['planned', 'added'] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

/** Whether a Task is closed: done, waived or cancelled. */
export const isClosed = (state: TaskState): boolean => state !== 'open';

/** The items a Task still waits for: those it depends on that are still open (or unknown). */
export function waitingOn(task: { readonly dependsOn: readonly string[] }, tasks: readonly { readonly itemKey: string; readonly state: TaskState }[]): string[] {
  return task.dependsOn.filter((key) => {
    const state = tasks.find(other => other.itemKey === key)?.state;
    return state === undefined || state === 'open';
  });
}

/** Whether an open Task is past its due day on the Checklist's own time zone: the due day itself is never overdue. */
export function isOverdue(task: { readonly state: TaskState; readonly dueOn: LocalDate | null }, now: Instant, zone: TimeZone): boolean {
  if (task.state !== 'open' || task.dueOn === null) return false;
  return Instant.inZone(now, zone).date > task.dueOn;
}

/** The first instant a Task is overdue: the start of the day after its due day, in the Checklist's zone. */
export function overdueFrom(dueOn: LocalDate, zone: TimeZone): Instant {
  return Instant.startOfDay(LocalDate.addDays(dueOn, 1), zone);
}

/** Why the evidence given cannot complete a Task requiring this, or `null` when its kind and shape fit (the owning module still answers for it). */
export function evidenceProblem(requirement: EvidenceRequirement, evidence: Evidence | null): string | null {
  if (requirement.kind === 'none') return evidence === null || evidence.kind === 'none' ? null : 'evidence_kind';
  if (evidence === null || evidence.kind === 'none') return 'evidence_required';
  if (evidence.kind !== requirement.kind) return 'evidence_kind';
  switch (evidence.kind) {
    case 'confirmation':
      return evidence.confirmed ? null : 'confirmation_required';
    case 'document':
      return Boolean(evidence.documentId) !== Boolean(evidence.requestId) ? null : 'evidence_reference_required';
    case 'questionnaire':
      return evidence.admissionId ? null : 'evidence_reference_required';
    case 'acceptance':
      return evidence.requestId ? null : 'evidence_reference_required';
    case 'record':
      if (requirement.kind === 'record' && evidence.recordKind !== requirement.recordKind) return 'evidence_kind';
      return evidence.ref.trim() ? null : 'evidence_reference_required';
  }
}
