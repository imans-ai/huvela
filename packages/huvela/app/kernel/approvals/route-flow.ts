/**
 * The pure part of the route flow editor and of the read-only route: a route's stages as a stage
 * track, a stage in words, which stages a Country Pack locks, and what a new version changes
 * against the version in force, as `DiffPane` groups. No Nuxt or Vue runtime import.
 */
import type { DiffGroup, DiffRow, Stage } from '../visual';
import { type ApproverRule, type Condition, type DueRule, type RouteDefinition, type StageDefinition, quorumText, ruleText, stageName } from './forms';

type Translate = (key: string, params?: Record<string, unknown>, plural?: number) => string;

/** The words a route is put in: the translation and, optionally, the names of profiles and facts. */
export interface RouteWords {
  readonly t: Translate;
  readonly profile?: (key: string) => string;
  readonly fact?: (key: string) => string;
}

/** A published version, or the version about to be published, as the diff compares them. */
export interface RouteSnapshot {
  readonly name: string | null;
  readonly priority: number | null;
  readonly conditions: readonly Condition[];
  readonly retired: boolean;
  readonly definition: RouteDefinition;
}

/** The stages a Country Pack requires for a Request Type, as the routes read answers them. */
export type RequiredStages = readonly { readonly pack: string; readonly key: string }[];

/** What the flow editor starts from: the variant's latest version, or the default route for a new variant. */
export interface RouteStart {
  readonly definition: RouteDefinition;
  readonly name: string | null;
  readonly priority: number;
  readonly conditions: readonly Condition[];
  readonly retired: boolean;
}

/** The part of a draft route the editor's side form edits. */
export type RoutePart
  = | { readonly kind: 'variant' }
    | { readonly kind: 'stage'; readonly index: number }
    | { readonly kind: 'fallback' };

/** Why a stage cannot be moved, removed or have its seats changed: the pack that requires it, or `null`. */
export function lockReason(stage: { readonly key: string; readonly requiredBy?: string | null }, required: RequiredStages, t: Translate): string | null {
  const pack = stage.requiredBy || required.find(item => item.key === stage.key)?.pack;
  return pack ? t('huvela.approvals.track.locked', { pack: pack.toUpperCase() }) : null;
}

/** One condition in words: the fact, the comparison and the value. */
export function conditionText(condition: Condition, words: RouteWords): string {
  const fact = words.fact ? words.fact(condition.fact) : condition.fact;
  const operator = words.t(`huvela.approvals.operators.${condition.operator}`);
  if (condition.operator === 'present' || condition.operator === 'absent') return `${fact} ${operator}`;
  const value = Array.isArray(condition.value) ? condition.value.join(', ') : String(condition.value ?? '—');
  return `${fact} ${operator} ${value}`;
}

/** A list of conditions in words, `null` when there is none. */
export function conditionsText(conditions: readonly Condition[] | undefined, words: RouteWords): string | null {
  return conditions && conditions.length > 0 ? conditions.map(item => conditionText(item, words)).join(' · ') : null;
}

/** A due rule in words, `null` when there is none. */
export function dueText(due: DueRule | null | undefined, t: Translate): string | null {
  if (!due) return null;
  const key = due.unit === 'business_days' ? 'huvela.approvals.flow.due_business' : 'huvela.approvals.flow.due_calendar';
  return t(key, { count: due.amount }, due.amount);
}

/** A route's expiry in words. */
export function expiryText(expiry: DueRule | null | undefined, t: Translate): string {
  return expiry ? t('huvela.approvals.flow.expiry', { count: expiry.amount }, expiry.amount) : t('huvela.approvals.flow.no_expiry');
}

/** The seats of a stage in words, one per approver rule. */
export const seatsText = (stage: StageDefinition, words: RouteWords): string[] => stage.approvers.map(rule => ruleText(rule, words.t, words));

/** An approver rule in words (a fallback holder, an escalation target), `null` for none. */
export const ruleInWords = (rule: ApproverRule | null | undefined, words: RouteWords): string | null => (rule ? ruleText(rule, words.t, words) : null);

/** What a stage card and a stage's detail show, in words. */
export interface StageSummary {
  readonly name: string;
  readonly seats: readonly string[];
  readonly quorum: string;
  readonly due: string | null;
  readonly reminder: string | null;
  readonly escalation: string | null;
  readonly conditions: string | null;
}

export function stageSummary(stage: StageDefinition, words: RouteWords): StageSummary {
  const reminder = stage.reminders?.[0];
  const escalation = ruleInWords(stage.escalation, words);
  return {
    name: stageName(stage, words.t),
    seats: seatsText(stage, words),
    quorum: quorumText(stage.quorum, words.t),
    due: dueText(stage.due, words.t),
    reminder: reminder ? words.t('huvela.approvals.flow.reminder', { count: reminder }, reminder) : null,
    escalation: escalation ? words.t('huvela.approvals.track.escalation', { rule: escalation }) : null,
    conditions: conditionsText(stage.conditions, words),
  };
}

/** A stage of a route drawn on its own (not a case's): the route definition behind it, with its index. */
export interface RouteStage extends Stage {
  readonly index: number;
  readonly definition: StageDefinition;
}

/**
 * A route's stages for a read-only `StageTrack`, as the case page draws a case's: in route order,
 * nothing reached yet, each with its seats as actors, its quorum in words and the lock of a stage a
 * Country Pack requires.
 */
export function routeStages(route: RouteDefinition, words: RouteWords, required: RequiredStages = []): RouteStage[] {
  return route.stages.map((definition, index) => {
    const seats = definition.approvers.length;
    const needed = definition.quorum.kind === 'all' ? seats : definition.quorum.kind === 'any' ? 1 : definition.quorum.count;
    return {
      id: `stage-${index}`,
      index,
      definition,
      label: stageName(definition, words.t),
      state: 'waiting' as const,
      stateLabel: quorumText(definition.quorum, words.t),
      actors: seatsText(definition, words).map(name => ({ name })),
      quorum: seats > 1 ? { needed: Math.min(needed, seats), of: seats } : null,
      lockedReason: lockReason(definition, required, words.t),
    };
  });
}

const yesNo = (value: boolean, t: Translate) => t(value ? 'huvela.approvals.fact_values.yes' : 'huvela.approvals.fact_values.no');

function stageRows(stage: StageDefinition | undefined, position: number, total: number, words: RouteWords): (string | null)[] {
  if (!stage) return [null, null, null, null, null, null, null, null];
  const summary = stageSummary(stage, words);
  return [
    words.t('huvela.approvals.flow.diff.position_value', { position, total }),
    summary.name,
    summary.seats.join(' · '),
    summary.quorum,
    summary.due,
    summary.reminder,
    summary.escalation,
    summary.conditions,
  ];
}

const STAGE_ROWS = ['position', 'name', 'seats', 'quorum', 'due', 'reminder', 'escalation', 'conditions'] as const;

const rowsOf = (labels: readonly string[], before: readonly (string | null)[], after: readonly (string | null)[]): DiffRow[] =>
  labels.map((label, index) => ({ label, before: before[index] ?? null, after: after[index] ?? null }));

/**
 * What `next` changes against `previous`, as `DiffPane` groups: the variant (name, priority,
 * conditions, retired), each stage of `next` in its order matched with the stage of the same code
 * in `previous` (a new stage has nothing before it), then the stages `next` drops, then the
 * fallback holder and the expiry. A stage that only moved shows its position changed.
 */
export function routeDiff(previous: RouteSnapshot, next: RouteSnapshot, words: RouteWords): DiffGroup[] {
  const { t } = words;
  const label = (key: string) => t(`huvela.approvals.flow.diff.${key}`);
  const stageLabels = STAGE_ROWS.map(label);
  const before = previous.definition.stages;
  const after = next.definition.stages;
  const groups: DiffGroup[] = [{
    key: 'variant',
    label: label('variant'),
    rows: [
      { label: label('name'), before: previous.name, after: next.name },
      { label: label('priority'), before: previous.priority === null ? null : String(previous.priority), after: next.priority === null ? null : String(next.priority) },
      { label: label('conditions'), before: conditionsText(previous.conditions, words) ?? t('huvela.approvals.flow.always'), after: conditionsText(next.conditions, words) ?? t('huvela.approvals.flow.always') },
      { label: label('retired'), before: yesNo(previous.retired, t), after: yesNo(next.retired, t) },
    ],
  }];
  after.forEach((stage, index) => {
    const oldIndex = before.findIndex(item => item.key === stage.key);
    const old = before[oldIndex];
    const name = stageName(stage, t);
    groups.push({
      key: `stage:${stage.key}`,
      label: old ? t('huvela.approvals.flow.diff.stage', { name }) : t('huvela.approvals.flow.diff.added', { name }),
      rows: rowsOf(stageLabels, stageRows(old, oldIndex + 1, before.length, words), stageRows(stage, index + 1, after.length, words)),
    });
  });
  before.forEach((stage, index) => {
    if (after.some(item => item.key === stage.key)) return;
    groups.push({
      key: `removed:${stage.key}`,
      label: t('huvela.approvals.flow.diff.removed', { name: stageName(stage, t) }),
      rows: rowsOf(stageLabels, stageRows(stage, index + 1, before.length, words), stageRows(undefined, 0, after.length, words)),
    });
  });
  groups.push({
    key: 'fallback',
    label: label('fallback_group'),
    rows: [
      { label: label('fallback'), before: ruleInWords(previous.definition.fallback, words), after: ruleInWords(next.definition.fallback, words) },
      { label: label('expiry'), before: expiryText(previous.definition.expiry, t), after: expiryText(next.definition.expiry, t) },
    ],
  });
  return groups;
}
