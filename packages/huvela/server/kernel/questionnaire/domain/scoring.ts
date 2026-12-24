/**
 * Scoring (ADR 0009): a closed set of primitives an area combines in code. There are no stored
 * formulas: what a score means, its weights and its scale belong to the area that asks.
 *
 * - `scale_mapping`: the points one answer is worth (`{ '1': 0, '2': 25, … }` or by option id).
 * - `weighted_sum`: the sum of answers times their weights, each answer read as its number or
 *   through its own map.
 * - `enps`: an eNPS answer as +100 (promoter, 9–10), 0 (passive, 7–8) or −100 (detractor, 0–6),
 *   so that the mean over responses is the eNPS (`enpsOf`).
 *
 * Scale, eNPS, choice and yes/no items are scored; free text, dates, numbers, attachments, Persons
 * and headings are not. A "not applicable" answer counts as not answered.
 */
import { HuvelaError } from '../../errors';
import { type AnswerRow, type ItemType, type QuestionnaireDefinition, type QuestionnaireItem, isNotApplicable } from './definition';

export type ScoreMap = Readonly<Record<string, number>>;

export interface ScaleMappingScoring {
  readonly kind: 'scale_mapping';
  readonly item: string;
  readonly map: ScoreMap;
}
export interface WeightedSumScoring {
  readonly kind: 'weighted_sum';
  readonly parts: readonly { readonly item: string; readonly weight: number; readonly map?: ScoreMap }[];
}
export interface EnpsScoring {
  readonly kind: 'enps';
  readonly item: string;
}

export type Scoring = ScaleMappingScoring | WeightedSumScoring | EnpsScoring;

export interface Score {
  /** `null` when none of the scored items was answered. */
  readonly value: number | null;
  /** How many of the scored items were answered. */
  readonly answered: number;
  readonly of: number;
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

function refuse(message: string, path: readonly (string | number)[]): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path: ['scoring', ...path], message }] } });
}

const SCORED: readonly ItemType[] = ['scale', 'nps', 'single_choice', 'multi_choice', 'yes_no'];

function scoredItem(definition: QuestionnaireDefinition, id: string, path: readonly (string | number)[]): QuestionnaireItem {
  const item = definition.items.find(entry => entry.id === id);
  if (!item) refuse(`No item ${id} in this Questionnaire`, path);
  if (!SCORED.includes(item.type)) refuse(`Item ${id} is ${item.type === 'text' ? 'free text' : `a ${item.type} item`} and cannot be scored`, path);
  return item;
}

function checkMap(map: ScoreMap | undefined, item: QuestionnaireItem, path: readonly (string | number)[]): void {
  if (map === undefined) {
    if (item.type === 'single_choice' || item.type === 'multi_choice' || item.type === 'yes_no') refuse(`Item ${item.id} is a choice and needs a map`, path);
    return;
  }
  if (!Object.values(map).every(Number.isFinite)) refuse('A map gives a finite number of points', path);
}

/** The points of one item's answer rows: their number or their mapped value, summed over options. */
function pointsOf(rows: readonly AnswerRow[], map: ScoreMap | undefined): number | null {
  if (rows.length === 0) return null;
  let total = 0;
  for (const row of rows) {
    const key = row.option ?? String(row.number);
    const points = map ? map[key] : row.number;
    if (points === undefined || points === null) return null;
    total += points;
  }
  return total;
}

/** The eNPS contribution of one answer from 0 to 10. */
export function enpsContribution(answer: number): -100 | 0 | 100 {
  if (answer >= 9) return 100;
  return answer >= 7 ? 0 : -100;
}

/** The eNPS of a set of answers from 0 to 10: % promoters − % detractors, rounded; `null` for none. */
export function enpsOf(answers: readonly number[]): number | null {
  if (answers.length === 0) return null;
  const total = answers.reduce<number>((sum, answer) => sum + enpsContribution(answer), 0);
  return Math.round(total / answers.length);
}

/** Refuses a scoring that names an unknown, unscorable or unmapped item. */
export function checkScoring(definition: QuestionnaireDefinition, scoring: Scoring): void {
  switch (scoring.kind) {
    case 'scale_mapping':
      checkMap(scoring.map, scoredItem(definition, scoring.item, ['item']), ['map']);
      return;
    case 'enps':
      if (scoredItem(definition, scoring.item, ['item']).type !== 'nps') refuse(`Item ${scoring.item} is not an eNPS item`, ['item']);
      return;
    case 'weighted_sum':
      if (scoring.parts.length === 0) refuse('A weighted sum has at least one part', ['parts']);
      scoring.parts.forEach((part, index) => {
        if (!Number.isFinite(part.weight)) refuse('A weight is a finite number', ['parts', index, 'weight']);
        checkMap(part.map, scoredItem(definition, part.item, ['parts', index, 'item']), ['parts', index, 'map']);
      });
  }
}

/** The score of one response's answer rows. */
export function score(definition: QuestionnaireDefinition, rows: readonly AnswerRow[], scoring: Scoring): Score {
  checkScoring(definition, scoring);
  const of = (item: string) => rows.filter(row => row.item === item && !isNotApplicable(row));
  switch (scoring.kind) {
    case 'scale_mapping': {
      const value = pointsOf(of(scoring.item), scoring.map);
      return { value: value === null ? null : round(value), answered: value === null ? 0 : 1, of: 1 };
    }
    case 'enps': {
      const [row] = of(scoring.item);
      return row?.number == null
        ? { value: null, answered: 0, of: 1 }
        : { value: enpsContribution(row.number), answered: 1, of: 1 };
    }
    case 'weighted_sum': {
      let total = 0;
      let answered = 0;
      for (const part of scoring.parts) {
        const points = pointsOf(of(part.item), part.map);
        if (points === null) continue;
        total += points * part.weight;
        answered += 1;
      }
      return { value: answered === 0 ? null : round(total), answered, of: scoring.parts.length };
    }
  }
}
