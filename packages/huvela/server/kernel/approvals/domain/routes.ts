/**
 * Approval Routes as data (ADR 0007): ordered stages, each a set of seats decided in parallel with a
 * quorum, approver rules from a closed vocabulary, conditions from closed operators over the typed
 * facts a request type exports, a mandatory fallback holder and optional due, reminder, escalation
 * and expiry rules. No expressions and no graph: a route is a list.
 *
 * - `checkRoute(route, { facts, requiredStages })`: the problems that refuse a route when it is
 *   published (unknown facts, empty stages, a quorum larger than the seats, a stage a Country Pack
 *   requires that is missing or changed).
 * - `matches(conditions, facts)`: whether every condition holds.
 * - `applicableStages(route, facts)`: the stages a case goes through, in order.
 *
 * A seat is one approver rule of a stage; any one person the rule resolves to may fill it. The
 * quorum counts seats: `all` (every seat), `any` (one seat) or `n` seats.
 */
import type { Id } from '../../ids';
import type { DataClass } from '../../access';

/**
 * The types of the facts a request type exports for conditions, scopes and approver rules. A
 * `relationship` fact holds the id of an Employment Relationship the case names besides its subject
 * (the Reviewing Manager of a review); the rule "line manager of a fact" reads it. A `unit` fact
 * holds the id of an Organisational Unit (a transfer's destination); a Unit Head rule may read it.
 */
export const FACT_TYPES = ['number', 'text', 'boolean', 'date', 'code', 'legal_entity', 'relationship', 'unit'] as const;
export type FactType = (typeof FACT_TYPES)[number];

/** A fact's value: numbers for `number`, ISO dates for `date`, ids for `legal_entity` and `relationship`. */
export type FactValue = string | number | boolean | null;
export type Facts = Readonly<Record<string, FactValue>>;

/** The closed operators a condition may use. */
export const CONDITION_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'present', 'absent'] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export interface Condition {
  readonly fact: string;
  readonly operator: ConditionOperator;
  /** A value for comparisons, a list for `in`, nothing for `present` and `absent`. */
  readonly value?: FactValue | readonly FactValue[];
}

/** The closed vocabulary of approver rules. */
export const APPROVER_RULE_KINDS = ['line_manager', 'line_manager_of_fact', 'unit_head', 'profile_holders', 'person'] as const;
export type ApproverRuleKind = (typeof APPROVER_RULE_KINDS)[number];

/** Holders of an Access Profile in scope. */
export interface ProfileHoldersRule {
  readonly kind: 'profile_holders';
  /** The Access Profile's key (`hr_generalist`, or a customer profile's id). */
  readonly profile: string;
  /** A `legal_entity` fact naming the Legal Entity the holder's Grant must cover, instead of the subject's. */
  readonly scopeFact?: string | null;
  /** A Data Class the holder's Grant must carry for the subject. */
  readonly dataClass?: DataClass | null;
}

/**
 * The line manager at level n, as `people` resolves it on the day, of an Employment Relationship a
 * `relationship` fact of the case names, instead of the subject's (the line manager of the
 * Reviewing Manager, when the Reviewing Manager is not the reviewee's line manager).
 */
export interface LineManagerOfFactRule {
  readonly kind: 'line_manager_of_fact';
  /** A `relationship` fact the Request Type declares. */
  readonly fact: string;
  /** 1 to 5, as for `line_manager`. */
  readonly level: number;
}

/**
 * The Unit Head: of the subject's units on the day the stage activates, or of the unit a `unit`
 * fact names (a transfer's destination), as of the date a `date` fact names when one is given (the
 * effective date of the change, so the head who receives the person is asked).
 */
export interface UnitHeadRule {
  readonly kind: 'unit_head';
  /** A `unit` fact the Request Type declares; absent: the subject's units. */
  readonly unitFact?: string | null;
  /** A `date` fact the Request Type declares; absent: the day asked. */
  readonly onFact?: string | null;
}

export type ApproverRule
  = | { readonly kind: 'line_manager'; readonly level: number }
    | LineManagerOfFactRule
    | UnitHeadRule
    | ProfileHoldersRule
    | { readonly kind: 'person'; readonly personId: Id };

export type Quorum = { readonly kind: 'all' } | { readonly kind: 'any' } | { readonly kind: 'n'; readonly count: number };

/** A duration counted from a stage's activation (or a case's opening): business days on the subject's calendar, or calendar days. */
export interface DueRule {
  readonly amount: number;
  readonly unit: 'business_days' | 'calendar_days';
}

export interface StageDefinition {
  /** Stable within the route: `manager`, `hr`. */
  readonly key: string;
  /** The stage's name as the administrator wrote it, or a copy key for a route in code. */
  readonly label?: string | null;
  readonly approvers: readonly ApproverRule[];
  readonly quorum: Quorum;
  /** The stage applies only when every condition holds. */
  readonly conditions?: readonly Condition[];
  readonly due?: DueRule | null;
  /** Calendar days after activation on which pending approvers are reminded. */
  readonly reminders?: readonly number[];
  /** Who is added as an approver when the stage is overdue. Escalation adds people; it never decides. */
  readonly escalation?: ApproverRule | null;
  /** The Country Pack that requires this stage: it is never decided under the sole-authority exception. */
  readonly requiredBy?: string | null;
}

export interface RouteDefinition {
  readonly stages: readonly StageDefinition[];
  /** Who decides a stage nobody else can decide. Mandatory. */
  readonly fallback: ApproverRule;
  /** The case expires (neither approved nor rejected) this long after it opened. */
  readonly expiry?: DueRule | null;
}

/** A stage a Country Pack requires for a request type, registered by the pack and checked when a route is published. */
export interface RequiredStage {
  readonly requestType: string;
  readonly pack: string;
  readonly stage: StageDefinition;
}

export interface RouteProblem {
  readonly rule: string;
  readonly path: readonly (string | number)[];
}

const KEY = /^[a-z][a-z0-9_]*$/;
const MAX_STAGES = 10;
const MAX_SEATS = 10;

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).filter(([, inner]) => inner !== undefined && inner !== null).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item
  ));
}

/** Whether two rules are the same rule. */
export function sameRule(a: ApproverRule, b: ApproverRule): boolean {
  return canonical(a) === canonical(b);
}

function checkRule(rule: ApproverRule, facts: Readonly<Record<string, FactType>>, path: (string | number)[], problems: RouteProblem[]): void {
  if (!(APPROVER_RULE_KINDS as readonly string[]).includes(rule.kind)) {
    problems.push({ rule: 'unknown_approver_rule', path });
    return;
  }
  if ((rule.kind === 'line_manager' || rule.kind === 'line_manager_of_fact') && !(Number.isInteger(rule.level) && rule.level >= 1 && rule.level <= 5)) problems.push({ rule: 'manager_level', path: [...path, 'level'] });
  if (rule.kind === 'line_manager_of_fact' && facts[rule.fact] !== 'relationship') problems.push({ rule: 'relationship_fact', path: [...path, 'fact'] });
  if (rule.kind === 'unit_head') {
    if (rule.unitFact && facts[rule.unitFact] !== 'unit') problems.push({ rule: 'unit_fact', path: [...path, 'unitFact'] });
    if (rule.onFact && facts[rule.onFact] !== 'date') problems.push({ rule: 'date_fact', path: [...path, 'onFact'] });
  }
  if (rule.kind === 'profile_holders') {
    if (!rule.profile || rule.profile.trim() === '') problems.push({ rule: 'profile_required', path: [...path, 'profile'] });
    if (rule.scopeFact && facts[rule.scopeFact] !== 'legal_entity') problems.push({ rule: 'scope_fact', path: [...path, 'scopeFact'] });
  }
  if (rule.kind === 'person' && !rule.personId) problems.push({ rule: 'person_required', path: [...path, 'personId'] });
}

function checkConditions(conditions: readonly Condition[] | undefined, facts: Readonly<Record<string, FactType>>, path: (string | number)[], problems: RouteProblem[]): void {
  (conditions ?? []).forEach((condition, index) => {
    const at = [...path, index];
    const type = facts[condition.fact];
    if (!type) {
      problems.push({ rule: 'unknown_fact', path: [...at, 'fact'] });
      return;
    }
    if (!(CONDITION_OPERATORS as readonly string[]).includes(condition.operator)) {
      problems.push({ rule: 'unknown_operator', path: [...at, 'operator'] });
      return;
    }
    const ordered = ['gt', 'gte', 'lt', 'lte'].includes(condition.operator);
    if (ordered && type !== 'number' && type !== 'date') problems.push({ rule: 'operator_type', path: [...at, 'operator'] });
    if (condition.operator === 'in' && !Array.isArray(condition.value)) problems.push({ rule: 'value_list', path: [...at, 'value'] });
    const needsValue = !['present', 'absent'].includes(condition.operator);
    if (needsValue && (condition.value === undefined || condition.value === null)) problems.push({ rule: 'value_required', path: [...at, 'value'] });
    if (type === 'number' && ordered && typeof condition.value !== 'number') problems.push({ rule: 'value_type', path: [...at, 'value'] });
  });
}

function checkDue(due: DueRule | null | undefined, path: (string | number)[], problems: RouteProblem[]): void {
  if (!due) return;
  if (!(Number.isInteger(due.amount) && due.amount >= 1 && due.amount <= 365) || !['business_days', 'calendar_days'].includes(due.unit)) problems.push({ rule: 'due_rule', path });
}

/**
 * Every problem of a route for a request type with these facts, given the stages Country Packs
 * require for it. An empty list means the route can be published.
 */
export function checkRoute(route: RouteDefinition, input: { facts: Readonly<Record<string, FactType>>; requiredStages: readonly RequiredStage[] }): RouteProblem[] {
  const problems: RouteProblem[] = [];
  if (route.stages.length === 0) problems.push({ rule: 'no_stage', path: ['stages'] });
  if (route.stages.length > MAX_STAGES) problems.push({ rule: 'too_many_stages', path: ['stages'] });
  const keys = new Set<string>();
  route.stages.forEach((stage, index) => {
    const at: (string | number)[] = ['stages', index];
    if (!KEY.test(stage.key)) problems.push({ rule: 'stage_key', path: [...at, 'key'] });
    if (keys.has(stage.key)) problems.push({ rule: 'duplicate_stage', path: [...at, 'key'] });
    keys.add(stage.key);
    if (stage.approvers.length === 0) problems.push({ rule: 'empty_stage', path: [...at, 'approvers'] });
    if (stage.approvers.length > MAX_SEATS) problems.push({ rule: 'too_many_seats', path: [...at, 'approvers'] });
    stage.approvers.forEach((rule, seat) => checkRule(rule, input.facts, [...at, 'approvers', seat], problems));
    if (stage.quorum.kind === 'n' && !(Number.isInteger(stage.quorum.count) && stage.quorum.count >= 1 && stage.quorum.count <= stage.approvers.length)) {
      problems.push({ rule: 'quorum_count', path: [...at, 'quorum'] });
    }
    checkConditions(stage.conditions, input.facts, [...at, 'conditions'], problems);
    checkDue(stage.due, [...at, 'due'], problems);
    if ((stage.reminders ?? []).some(day => !(Number.isInteger(day) && day >= 1 && day <= 365))) problems.push({ rule: 'reminder_day', path: [...at, 'reminders'] });
    if (stage.escalation) checkRule(stage.escalation, input.facts, [...at, 'escalation'], problems);
  });
  checkRule(route.fallback, input.facts, ['fallback'], problems);
  checkDue(route.expiry, ['expiry'], problems);
  for (const required of input.requiredStages) {
    const index = route.stages.findIndex(stage => stage.key === required.stage.key);
    const stage = route.stages[index];
    if (!stage) {
      problems.push({ rule: 'required_stage_missing', path: ['stages', required.stage.key] });
      continue;
    }
    const kept = stage.requiredBy === required.pack
      && stage.quorum.kind === required.stage.quorum.kind
      && stage.approvers.length === required.stage.approvers.length
      && stage.approvers.every((rule, seat) => sameRule(rule, required.stage.approvers[seat]!))
      && canonical(stage.conditions ?? []) === canonical(required.stage.conditions ?? []);
    if (!kept) problems.push({ rule: 'required_stage_changed', path: ['stages', index] });
  }
  return problems;
}

function compare(left: FactValue, right: FactValue): number | null {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (typeof left === 'string' && typeof right === 'string') return left < right ? -1 : left > right ? 1 : 0;
  return null;
}

/** Whether one condition holds over the facts. A missing fact satisfies only `absent` and `ne`. */
export function holds(condition: Condition, facts: Facts): boolean {
  const value = facts[condition.fact] ?? null;
  const given = condition.value;
  switch (condition.operator) {
    case 'present': return value !== null && value !== '';
    case 'absent': return value === null || value === '';
    case 'eq': return value !== null && value === given;
    case 'ne': return value !== given;
    case 'in': return value !== null && Array.isArray(given) && given.includes(value);
    default: {
      if (value === null || given === undefined || given === null || Array.isArray(given)) return false;
      const order = compare(value, given as FactValue);
      if (order === null) return false;
      if (condition.operator === 'gt') return order > 0;
      if (condition.operator === 'gte') return order >= 0;
      if (condition.operator === 'lt') return order < 0;
      return order <= 0;
    }
  }
}

/** Whether every condition holds (no condition: always). */
export function matches(conditions: readonly Condition[] | undefined, facts: Facts): boolean {
  return (conditions ?? []).every(condition => holds(condition, facts));
}

/**
 * The stages a case goes through, in route order, with their index in the route. A stage a Country
 * Pack requires applies only when the subject's pack is that pack.
 */
export function applicableStages(route: RouteDefinition, input: { facts: Facts; pack: string | null }): { index: number; stage: StageDefinition }[] {
  return route.stages
    .map((stage, index) => ({ index, stage }))
    .filter(({ stage }) => matches(stage.conditions, input.facts) && (!stage.requiredBy || stage.requiredBy === input.pack));
}

/**
 * The `relationship` facts the approver rules of these stages and the fallback read (each once, in
 * order): a case must name each of them for its approvers to be found.
 */
export function factsRead(stages: readonly StageDefinition[], fallback: ApproverRule): string[] {
  const rules = [...stages.flatMap(stage => [...stage.approvers, ...(stage.escalation ? [stage.escalation] : [])]), fallback];
  return [...new Set(rules.flatMap(rule => (rule.kind === 'line_manager_of_fact' ? [rule.fact] : [])))];
}

/** The facts as a request type declared them: unknown names refused, values of the declared type. */
export function checkFacts(facts: Facts, declared: Readonly<Record<string, FactType>>): RouteProblem[] {
  const problems: RouteProblem[] = [];
  for (const [name, value] of Object.entries(facts)) {
    const type = declared[name];
    if (!type) {
      problems.push({ rule: 'unknown_fact', path: ['facts', name] });
      continue;
    }
    if (value !== null && !ofType(value, type)) problems.push({ rule: 'fact_type', path: ['facts', name] });
  }
  return problems;
}

function ofType(value: FactValue, type: FactType): boolean {
  switch (type) {
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'date': return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    default: return typeof value === 'string' && value.trim() !== '';
  }
}
