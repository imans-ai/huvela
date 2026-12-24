/**
 * The results of a closed `rater_group` collection (ADR 0171, ADR 0101): pure functions over its
 * responses.
 *
 * - The cut is chosen by a rule fixed here, from answered counts only, so nobody improvises it
 *   after seeing results: every Relation that has answers has at least the minimum → one group per
 *   Relation; otherwise the Relations pooled, when the pool has the minimum; otherwise nothing.
 *   Exactly one cut is computed, never two of the same answers, so no group can be recovered by
 *   subtracting one figure from another.
 * - Each group gives, per item, exact figures the caller scores with: Respondents who answered
 *   and, for scale and eNPS items, the sum of their points (a `number` item: the exact decimal
 *   sum); "not applicable" is counted apart; choices give their distribution. An item fewer than
 *   the minimum answered is hidden in that group.
 * - Free text is not part of a group; the entry point returns it under random handles.
 */
import { HuvelaError } from '../../errors';
import { type AnswerRow, type ItemType, type QuestionnaireDefinition, type QuestionnaireItem, YES_NO, isNotApplicable } from './definition';
import { belowMinimum } from '../../disclosure';
import type { CountOf } from './aggregate';

/** Which cut the rule selected: one group per Relation, one pooled group, or nothing. */
export type RaterCut = 'relations' | 'pooled' | 'none';

/** One response as the rule reads it: its Relation and its answer rows. */
export interface RaterResponse {
  readonly relation: string | null;
  readonly answers: readonly AnswerRow[];
}

/** An item hidden in a group: fewer than the minimum answered it. */
export interface HiddenRaterItem {
  readonly item: string;
  readonly type: ItemType;
  readonly suppressed: true;
}

export interface ShownRaterItem {
  readonly item: string;
  readonly type: ItemType;
  readonly suppressed: false;
  /** Respondents who answered it (scale and eNPS: with a point; multiple choice: with any option). */
  readonly count: number;
  /** Scale and eNPS: the exact sum of the points given. */
  readonly sum?: number;
  /** `number` items: the exact sum as decimal text. */
  readonly decimalSum?: string;
  /** Scale and eNPS items that allow it: Respondents who answered "not applicable". */
  readonly notApplicable?: number;
  /** Scale, eNPS, choices and yes/no: answers per point or option. */
  readonly distribution?: readonly CountOf[];
}

export type RaterItem = HiddenRaterItem | ShownRaterItem;

export interface RaterGroup {
  /** The one Relation of a per-Relation group, or every Relation pooled (those with answers). */
  readonly relations: readonly string[];
  readonly responses: number;
  readonly items: readonly RaterItem[];
}

export interface RaterGroupCut {
  readonly cut: RaterCut;
  /** Per Relation, in the caller's order; one pooled group; or none. */
  readonly groups: readonly RaterGroup[];
}

function refuse(message: string, path: readonly (string | number)[]): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path, message }] } });
}

/** The Relations as the caller names them: at least one, distinct, non-empty codes. */
export function parseRelations(relations: unknown): string[] {
  if (!Array.isArray(relations) || relations.length === 0) refuse('At least one Relation', ['relations']);
  relations.forEach((relation: unknown, index) => {
    if (typeof relation !== 'string' || relation.length === 0 || relations.indexOf(relation) !== index) refuse('Distinct Relation codes', ['relations', index]);
  });
  return relations as string[];
}

/** The cut the fixed rule selects from the answered count of each Relation. */
export function selectCut(counts: ReadonlyMap<string, number>, minimum: number): RaterCut {
  const answered = [...counts.values()].filter(count => count > 0);
  if (answered.length > 0 && answered.every(count => !belowMinimum(count, minimum))) return 'relations';
  const pooled = answered.reduce((sum, count) => sum + count, 0);
  return pooled === 0 || belowMinimum(pooled, minimum) ? 'none' : 'pooled';
}

function pointsOf(item: QuestionnaireItem): string[] {
  if (item.type === 'scale') return Array.from({ length: item.scale.max - item.scale.min + 1 }, (_, i) => String(item.scale.min + i));
  if (item.type === 'nps') return Array.from({ length: 11 }, (_, i) => String(i));
  if (item.type === 'yes_no') return [...YES_NO];
  if ('options' in item) return item.options.filter(option => !option.hidden).map(option => option.id);
  return [];
}

/** The exact sum of decimal texts with at most `decimals` places, as decimal text. */
export function decimalSum(values: readonly string[], decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const scaled = values.reduce((sum, value) => {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
    const units = BigInt(whole) * scale + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
    return sum + (negative ? -units : units);
  }, 0n);
  if (decimals === 0) return scaled.toString();
  const sign = scaled < 0n ? '-' : '';
  const magnitude = scaled < 0n ? -scaled : scaled;
  const fraction = (magnitude % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${sign}${magnitude / scale}${fraction ? `.${fraction}` : ''}`;
}

function itemOf(item: QuestionnaireItem, responses: readonly RaterResponse[], minimum: number): RaterItem {
  const rowsByResponse = responses.map(response => response.answers.filter(row => row.item === item.id)).filter(rows => rows.length > 0);
  const notApplicable = rowsByResponse.filter(rows => rows.every(isNotApplicable)).length;
  const count = rowsByResponse.length - notApplicable;
  if (belowMinimum(count + notApplicable, minimum) || belowMinimum(count, minimum)) return { item: item.id, type: item.type, suppressed: true };
  const counted = rowsByResponse.flat().filter(row => !isNotApplicable(row));
  const shown = { item: item.id, type: item.type, suppressed: false as const, count };
  if (item.type === 'number') return { ...shown, decimalSum: decimalSum(counted.map(row => row.text ?? '0'), item.decimals ?? 0) };
  const points = pointsOf(item);
  if (points.length === 0) return shown;
  const tally = new Map(points.map(point => [point, 0]));
  for (const row of counted) {
    const key = row.option ?? String(row.number);
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const distribution = [...tally].map(([value, total]) => ({ value, count: total }));
  if (item.type !== 'scale' && item.type !== 'nps') return { ...shown, distribution };
  return {
    ...shown,
    sum: counted.reduce((sum, row) => sum + (row.number ?? 0), 0),
    ...(item.allowNotApplicable ? { notApplicable } : {}),
    distribution,
  };
}

/**
 * The one cut of a rater group's responses the rule selects, over the caller's `relations`.
 * Every response must carry one of them: a Relation left out would let two calls cut the same
 * answers two ways, so the caller names them all.
 */
export function raterGroupCut(definition: QuestionnaireDefinition, responses: readonly RaterResponse[], relations: readonly string[], minimum: number): RaterGroupCut {
  const counts = new Map(relations.map(relation => [relation, 0]));
  for (const { relation } of responses) {
    const current = relation === null ? undefined : counts.get(relation);
    if (relation === null || current === undefined) {
      throw new HuvelaError('domain_rule_violated', {
        i18nKey: 'huvela.questionnaire.errors.rater_relations_incomplete',
        message: 'Name every Relation that answered this rater group',
      });
    }
    counts.set(relation, current + 1);
  }
  const cut = selectCut(counts, minimum);
  const items = definition.items.filter(item => !item.hidden && item.type !== 'text' && item.type !== 'heading');
  const groupOf = (members: readonly string[]): RaterGroup => {
    const chosen = responses.filter(response => response.relation !== null && members.includes(response.relation));
    return { relations: members, responses: chosen.length, items: items.map(item => itemOf(item, chosen, minimum)) };
  };
  const answered = relations.filter(relation => (counts.get(relation) ?? 0) > 0);
  if (cut === 'relations') return { cut, groups: answered.map(relation => groupOf([relation])) };
  if (cut === 'pooled') return { cut, groups: [groupOf(answered)] };
  return { cut, groups: [] };
}
