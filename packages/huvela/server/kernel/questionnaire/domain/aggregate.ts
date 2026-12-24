/**
 * Aggregates of a collection (ADR 0009): the statistics of each requested cell, with small cells
 * suppressed by the `disclosure` kernel's lattice (ADR 0063). The only shape in which results of an
 * anonymous or confidential collection leave the engine.
 *
 * - A request names filters (dimension = value) and the dimensions to break down by. The answer
 *   has the filtered total and one cell per combination of the breakdown's values.
 * - A hidden cell carries its group values and nothing else: no count, no statistic.
 * - In a shown cell, an item answered by fewer Respondents than the minimum group size is hidden
 *   too (optional items).
 * - Free text never enters a breakdown or a filtered result: it is returned only for the whole
 *   collection, sorted alphabetically (never in answering order), when enough Respondents wrote.
 * - "Not applicable" is counted apart (`notApplicable`) and left out of the mean, the eNPS and the
 *   distribution. An item is hidden when the Respondents who answered it, either way, or those who
 *   gave it a point are fewer than the minimum.
 * - Dates, numbers, attachments and Persons are counted, never listed: no distribution. Headings
 *   are not items of a result.
 */
import { HuvelaError } from '../../errors';
import { type AnswerRow, type ItemType, type QuestionnaireDefinition, type QuestionnaireItem, YES_NO, isNotApplicable } from './definition';
import { enpsOf } from './scoring';
import { ANY, type Coordinate, belowMinimum, suppressionLattice } from '../../disclosure';

/** One response as the aggregate reads it: its group values and its answer rows. */
export interface AggregatedResponse {
  readonly group: Readonly<Record<string, string | null>>;
  readonly answers: readonly AnswerRow[];
}

export interface AggregateRequest {
  /** The collection's dimensions, in their declared order. */
  readonly dimensions: readonly string[];
  readonly groupBy?: readonly string[];
  readonly filters?: Readonly<Record<string, string | null>>;
  /** `null`: nothing is suppressed (an identified collection). */
  readonly minGroupSize: number | null;
}

export interface CountOf {
  /** The option id, or the scale point as a string. */
  readonly value: string;
  readonly count: number;
}

/** An item hidden in a shown cell: too few Respondents answered it. */
export interface HiddenItem {
  readonly item: string;
  readonly type: ItemType;
  readonly suppressed: true;
}

export interface ShownItem {
  readonly item: string;
  readonly type: ItemType;
  readonly suppressed: false;
  /** Respondents who answered the item (scale and eNPS: with a point). */
  readonly answered: number;
  /** Scale and eNPS items that allow it: Respondents who answered "not applicable". */
  readonly notApplicable?: number;
  /** Scale and eNPS items: the mean answer, to two decimals. */
  readonly mean?: number | null;
  /** eNPS items: % promoters − % detractors. */
  readonly enps?: number | null;
  /** Empty for dates, numbers, attachments and Persons. */
  readonly distribution: readonly CountOf[];
}

export type ItemResult = HiddenItem | ShownItem;

/** A hidden cell carries its group values and nothing else. */
export interface HiddenCell {
  readonly group: Readonly<Record<string, string | null>>;
  readonly suppressed: true;
}

export interface ShownCell {
  readonly group: Readonly<Record<string, string | null>>;
  readonly suppressed: false;
  readonly responses: number;
  readonly items: readonly ItemResult[];
}

export type CellResult = HiddenCell | ShownCell;

export type TextResult = { readonly item: string; readonly suppressed: true } | { readonly item: string; readonly suppressed: false; readonly answers: readonly string[] };

export interface AggregateResult {
  /** The filtered population as a whole. */
  readonly total: CellResult;
  /** One cell per combination of the breakdown's values that has responses; empty without `groupBy`. */
  readonly cells: readonly CellResult[];
  /** Free-text answers, only for the whole collection (no filters, no breakdown). */
  readonly texts: readonly TextResult[] | null;
}

function refuse(message: string, path: readonly (string | number)[]): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path, message }] } });
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function pointsOf(item: QuestionnaireItem): string[] {
  if (item.type === 'scale') return Array.from({ length: item.scale.max - item.scale.min + 1 }, (_, i) => String(item.scale.min + i));
  if (item.type === 'nps') return Array.from({ length: 11 }, (_, i) => String(i));
  if (item.type === 'yes_no') return [...YES_NO];
  if ('options' in item) return item.options.filter(option => !option.hidden).map(option => option.id);
  return [];
}

/** Item types whose answers are tallied by value. */
const TALLIED: readonly ItemType[] = ['scale', 'nps', 'single_choice', 'multi_choice', 'yes_no'];

function itemResult(item: QuestionnaireItem, responses: readonly AggregatedResponse[], minimum: number | null): ItemResult {
  const rowsByResponse = responses.map(response => response.answers.filter(row => row.item === item.id)).filter(rows => rows.length > 0);
  const notApplicable = rowsByResponse.filter(rows => rows.every(isNotApplicable)).length;
  const answered = rowsByResponse.length - notApplicable;
  if (belowMinimum(answered + notApplicable, minimum) || belowMinimum(answered, minimum)) return { item: item.id, type: item.type, suppressed: true };
  const counted = rowsByResponse.flat().filter(row => !isNotApplicable(row));
  const tally = new Map(pointsOf(item).map(point => [point, 0]));
  if (TALLIED.includes(item.type)) {
    for (const row of counted) {
      const key = row.option ?? String(row.number);
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  }
  const distribution = [...tally].map(([value, count]) => ({ value, count }));
  if (item.type !== 'scale' && item.type !== 'nps') return { item: item.id, type: item.type, suppressed: false, answered, distribution };
  const numbers = counted.map(row => row.number!);
  const mean = numbers.length === 0 ? null : round2(numbers.reduce((sum, value) => sum + value, 0) / numbers.length);
  return {
    item: item.id,
    type: item.type,
    suppressed: false,
    answered,
    ...(item.allowNotApplicable ? { notApplicable } : {}),
    mean,
    ...(item.type === 'nps' ? { enps: enpsOf(numbers) } : {}),
    distribution,
  };
}

/** The suppressed statistics of the requested cells of a collection's responses. */
export function aggregateResponses(definition: QuestionnaireDefinition, responses: readonly AggregatedResponse[], request: AggregateRequest): AggregateResult {
  const { dimensions, minGroupSize } = request;
  const groupBy = request.groupBy ?? [];
  const filters = request.filters ?? {};
  groupBy.forEach((dimension, index) => {
    if (!dimensions.includes(dimension)) refuse(`${dimension} is not a dimension of this collection`, ['groupBy', index]);
    if (dimension in filters) refuse(`${dimension} is both filtered and broken down`, ['groupBy', index]);
  });
  if (new Set(groupBy).size !== groupBy.length) refuse('A dimension is broken down once', ['groupBy']);
  for (const dimension of Object.keys(filters)) {
    if (!dimensions.includes(dimension)) refuse(`${dimension} is not a dimension of this collection`, ['filters', dimension]);
  }

  const valuesOf = (response: AggregatedResponse) => dimensions.map(dimension => response.group[dimension] ?? null);
  const atoms = new Map<string, { values: (string | null)[]; count: number }>();
  for (const response of responses) {
    const values = valuesOf(response);
    const key = JSON.stringify(values);
    const atom = atoms.get(key);
    if (atom) atom.count += 1;
    else atoms.set(key, { values, count: 1 });
  }
  const lattice = suppressionLattice([...atoms.values()], dimensions.length, minGroupSize);
  const open = groupBy.map(dimension => dimensions.indexOf(dimension));
  const pattern: Coordinate[] = dimensions.map(dimension => (dimension in filters ? filters[dimension] ?? null : ANY));
  const items = definition.items.filter(item => !item.hidden && item.type !== 'text' && item.type !== 'heading');

  const cellOf = (cell: readonly Coordinate[], groupDimensions: readonly number[]): CellResult => {
    const group = Object.fromEntries(groupDimensions.map(dimension => [dimensions[dimension]!, cell[dimension] as string | null]));
    if (lattice.hidden(cell)) return { group, suppressed: true };
    const members = responses.filter(response => valuesOf(response).every((value, dimension) => cell[dimension] === ANY || cell[dimension] === value));
    return { group, suppressed: false, responses: members.length, items: items.map(item => itemResult(item, members, minGroupSize)) };
  };

  const total = cellOf(pattern, []);
  const cells = groupBy.length === 0 ? [] : lattice.cellsMatching(pattern, open).map(cell => cellOf(cell, open));
  const whole = groupBy.length === 0 && Object.keys(filters).length === 0;
  return { total, cells, texts: whole ? textsOf(definition, responses, total.suppressed, minGroupSize) : null };
}

/** The free-text answers of the whole collection, alphabetically, each item hidden below the minimum. */
function textsOf(definition: QuestionnaireDefinition, responses: readonly AggregatedResponse[], totalHidden: boolean, minimum: number | null): TextResult[] {
  return definition.items.filter(item => item.type === 'text' && !item.hidden).map((item): TextResult => {
    const answers = responses.flatMap(response => response.answers.filter(row => row.item === item.id && row.text !== null).map(row => row.text!));
    if (totalHidden || belowMinimum(answers.length, minimum)) return { item: item.id, suppressed: true };
    return { item: item.id, suppressed: false, answers: answers.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
  });
}
