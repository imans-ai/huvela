/**
 * The Release of a `survey` Collection (ADR 0130): computed once, at close, from the sealed buffer
 * and the frozen Release Plan, through the `disclosure` kernel's joint rule. Nothing here
 * suppresses on its own: each cell's and each item's decision is `decideTable`'s; this file turns
 * the decisions into what may be shown.
 *
 * - A **hidden** cell carries its group values, its admitted count (known before anyone answered)
 *   and its minimum, nothing else.
 * - A **shown** cell carries how many answered: exact for the total and for cells of 20 or more
 *   admitted people, a range elsewhere. Per item:
 *   - `shown` (at or above the detail minimum): the share of each band and of each answer as whole
 *     percentages, the mean and the eNPS, and how many answered as a range, never exactly;
 *   - `band_only`: only the share of each band, in 5-point steps that sum to 100 (largest
 *     remainder), and "fewer than the detail minimum";
 *   - `hidden`: nothing.
 * - A **composite** is the mean of its items' shares of its band, shown only where every one of its
 *   items is `shown`, computed from the released figures alone.
 * - **Texts** of an item are kept only when the Release is `released` and the item received the
 *   plan's comment minimum of non-empty answers; they leave with nothing that links them to a
 *   response.
 * - An `insufficient` Release (a hidden total) carries no cell, no item and no text.
 *
 * "Not applicable" is not a substantive answer: it is counted nowhere and left out of every share.
 */
import { type CandidateCell, JOINT_RULE_VERSION, type Outcome, candidateCells, decideTable } from '../../disclosure';
import { type AnswerRow, type QuestionnaireDefinition, type QuestionnaireItem, isNotApplicable } from './definition';
import { enpsOf } from './scoring';
import { type ReleasePlan, TOTAL_VIEW, releasedItems, valuesOf } from './plan';

/** The version of this computation, stored with every Release beside the joint rule's. */
export const RELEASE_ALGORITHM = 'questionnaire.release.v1';
/** A cell with at least this many admitted people shows its exact answered count. */
export const EXACT_PARTICIPATION_FROM = 20;
/** The upper bounds of the ranges a count is published in. */
const RANGE_EDGES = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000] as const;

/** One sealed answer set: a random id, its coarsened group values and its answer rows. */
export interface SealedRow {
  readonly id: string;
  readonly group: Readonly<Record<string, string | null>>;
  readonly answers: readonly AnswerRow[];
}

/** A count as published: exact, or a range `[from, below)`; `below: null` is open-ended. */
export type PublishedCount
  = | { readonly exact: number }
    | { readonly from: number; readonly below: number | null };

export interface Share {
  readonly value: string;
  readonly percent: number;
}

export type ReleasedItem
  = | { readonly decision: 'hidden' }
    | {
      readonly decision: 'band_only';
      readonly answered: { readonly from: 0; readonly below: number };
      readonly bands: readonly Share[];
    }
    | {
      readonly decision: 'shown';
      readonly answered: PublishedCount;
      readonly bands: readonly Share[];
      readonly distribution: readonly Share[];
      readonly mean: number | null;
      readonly enps: number | null;
    };

export interface ReleasedCell {
  readonly key: string;
  /** The views this cell belongs to (`total` for the whole Collection). */
  readonly views: readonly string[];
  readonly group: Readonly<Record<string, string | null>>;
  readonly decision: 'shown' | 'hidden';
  readonly minimum: number;
  /** People admitted to the cell, when the plan's expected groups say (always for the total). */
  readonly admitted: number | null;
  /** `null` where the cell is hidden. */
  readonly answered: PublishedCount | null;
  readonly items: Readonly<Record<string, ReleasedItem>>;
  readonly composites: Readonly<Record<string, number | null>>;
}

/** The stored Release: never changed after close. */
export interface ReleaseDocument {
  readonly algorithm: typeof RELEASE_ALGORITHM;
  readonly disclosure: typeof JOINT_RULE_VERSION;
  readonly outcome: Outcome;
  /** Why nothing was released: too few answers, or the Collection was open for 24 months. */
  readonly insufficient: 'below_minimum' | 'expired' | null;
  /** Each view's outcome, `total` included. */
  readonly views: Readonly<Record<string, Outcome>>;
  readonly cells: readonly ReleasedCell[];
  /** Whether each text item's comments were kept (`reviewableTexts`). */
  readonly texts: readonly { readonly item: string; readonly available: boolean }[];
}

export interface ReleaseInput {
  readonly definition: QuestionnaireDefinition;
  readonly plan: ReleasePlan;
  /** The Collection's minimum group size (its family's at opening, or the caller's if higher). */
  readonly minimum: number;
  /** Admitted, not withdrawn, at close. */
  readonly admitted: number;
  readonly rows: readonly SealedRow[];
}

export interface ComputedRelease {
  readonly document: ReleaseDocument;
  /** The comments to keep, by item, in no particular order; the caller shuffles them. */
  readonly texts: readonly { readonly item: string; readonly text: string }[];
}

/** The range `n` is published in: from the floor, then by the fixed edges. */
export function rangeOf(n: number, floor: number): PublishedCount {
  if (n < floor) return { from: 0, below: floor };
  const edges = [floor, ...RANGE_EDGES.filter(edge => edge > floor)];
  for (let index = 0; index < edges.length - 1; index += 1) {
    if (n < edges[index + 1]!) return { from: edges[index]!, below: edges[index + 1]! };
  }
  return { from: edges[edges.length - 1]!, below: null };
}

const roundHalfUp = (value: number) => Math.floor(value + 0.5);

/** Whole percentages of `counts`, each rounded half up. */
function percentages(counts: readonly [string, number][], total: number): Share[] {
  return counts.map(([value, count]) => ({ value, percent: total === 0 ? 0 : roundHalfUp((count * 100) / total) }));
}

/** Percentages in steps of `step` that sum to 100, by largest remainder; ties go to the earlier value. */
export function steppedShares(counts: readonly [string, number][], step: number): Share[] {
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) return counts.map(([value]) => ({ value, percent: 0 }));
  const units = 100 / step;
  const exact = counts.map(([value, count], index) => ({ value, index, quota: (count * units) / total }));
  const floors = exact.map(entry => Math.floor(entry.quota));
  let left = units - floors.reduce((sum, value) => sum + value, 0);
  const order = [...exact].sort((a, b) => (b.quota - Math.floor(b.quota)) - (a.quota - Math.floor(a.quota)) || a.index - b.index);
  for (const entry of order) {
    if (left <= 0) break;
    floors[entry.index] = floors[entry.index]! + 1;
    left -= 1;
  }
  return exact.map((entry, index) => ({ value: entry.value, percent: floors[index]! * step }));
}

/** The substantive answer of a row set to an item, as one band key for the joint rule. */
function substantiveOf(item: QuestionnaireItem, rows: readonly AnswerRow[]): string[] | null {
  const mine = rows.filter(row => row.item === item.id && !isNotApplicable(row));
  if (mine.length === 0) return null;
  return mine.map(row => row.option ?? String(row.number)).sort();
}

function bandOf(item: QuestionnaireItem, values: readonly string[], plan: ReleasePlan): string {
  const map = plan.bands[item.id];
  if (map && values.length === 1) return map[values[0]!] ?? values[0]!;
  return values.join('+');
}

/** The bands an item's shares are given in: its band map's, in first-seen order, else its answers. */
function bandKeys(item: QuestionnaireItem, plan: ReleasePlan): string[] {
  const map = plan.bands[item.id];
  return map ? [...new Set(valuesOf(item).map(value => map[value]!))] : valuesOf(item);
}

interface ItemFigures {
  readonly answered: number;
  readonly bands: [string, number][];
  readonly distribution: [string, number][];
  readonly numbers: number[];
}

function figuresOf(item: QuestionnaireItem, plan: ReleasePlan, rows: readonly SealedRow[]): ItemFigures {
  const values = valuesOf(item);
  const tally = new Map(values.map(value => [value, 0]));
  const bandTally = new Map(bandKeys(item, plan).map(band => [band, 0]));
  const map = plan.bands[item.id];
  const numbers: number[] = [];
  let answered = 0;
  for (const row of rows) {
    const chosen = substantiveOf(item, row.answers);
    if (chosen === null) continue;
    answered += 1;
    for (const value of chosen) {
      tally.set(value, (tally.get(value) ?? 0) + 1);
      const band = map?.[value] ?? value;
      bandTally.set(band, (bandTally.get(band) ?? 0) + 1);
    }
    if (item.type === 'scale' || item.type === 'nps') numbers.push(Number(chosen[0]));
  }
  return { answered, bands: [...bandTally], distribution: [...tally], numbers };
}

function releasedItem(item: QuestionnaireItem, decision: 'shown' | 'hidden' | 'band_only', figures: ItemFigures, plan: ReleasePlan): ReleasedItem {
  if (decision === 'hidden') return { decision };
  if (decision === 'band_only') {
    return { decision, answered: { from: 0, below: plan.detailMinimum }, bands: steppedShares(figures.bands, 5) };
  }
  // A multiple choice counts each Respondent once per option: its shares are of Respondents.
  const bandTotal = item.type === 'multi_choice' ? figures.answered : figures.bands.reduce((sum, [, count]) => sum + count, 0);
  const numeric = item.type === 'scale' || item.type === 'nps';
  const mean = numeric && figures.numbers.length > 0
    ? Math.round((figures.numbers.reduce((sum, value) => sum + value, 0) / figures.numbers.length) * 100) / 100
    : null;
  return {
    decision,
    answered: rangeOf(figures.answered, plan.detailMinimum),
    bands: percentages(figures.bands, bandTotal),
    distribution: percentages(figures.distribution, figures.answered),
    mean,
    enps: item.type === 'nps' && figures.numbers.length > 0 ? enpsOf(figures.numbers) : null,
  };
}

/** The cells of the plan, with admitted counts only where the expected groups hold every answer. */
function cellsOf(plan: ReleasePlan, rows: readonly SealedRow[]): CandidateCell[] {
  const codes = plan.dimensions.map(dimension => dimension.code);
  const project = (group: Readonly<Record<string, string | null>>) => Object.fromEntries(codes.map(code => [code, group[code] ?? null]));
  const cells = candidateCells({
    views: plan.views,
    rows: rows.map(row => ({ id: row.id, group: project(row.group) })),
    ...(plan.expectedGroups.length > 0 ? { expected: plan.expectedGroups } : {}),
  });
  // A forecast that fell short of the answers counted in a cell is no longer known: drop it.
  return cells.map((cell) => {
    const members = typeof cell.members === 'number' ? cell.members : cell.members.length;
    if (cell.admitted === undefined || cell.admitted >= members) return cell;
    return { key: cell.key, fixed: cell.fixed, members: cell.members };
  });
}

/** The sealed rows behind a cell. */
function rowsIn(cell: CandidateCell, rows: readonly SealedRow[]): SealedRow[] {
  const members = new Set(typeof cell.members === 'number' ? [] : cell.members);
  return rows.filter(row => members.has(row.id));
}

/**
 * The Release of a closed survey: the cells of every planned view and the total, decided by the
 * joint rule, with what each may show, and the texts to keep.
 */
export function computeRelease(input: ReleaseInput): ComputedRelease {
  const { definition, plan, rows } = input;
  const items = releasedItems(definition);
  const textItems = definition.items.filter(item => item.type === 'text' && !item.hidden);
  const cells = cellsOf(plan, rows);
  const decided = decideTable({
    minimum: { family: input.minimum },
    dimensions: plan.dimensions.map(dimension => ({ code: dimension.code, ...(dimension.minimum !== undefined ? { minimum: dimension.minimum } : {}) })),
    views: plan.views,
    cells,
    items: items.map((item) => {
      const bands: Record<string, string> = {};
      for (const row of rows) {
        const chosen = substantiveOf(item, row.answers);
        if (chosen !== null) bands[row.id] = bandOf(item, chosen, plan);
      }
      return { key: item.id, bands };
    }),
    detailMinimum: plan.detailMinimum,
  });
  const views: Record<string, Outcome> = { [TOTAL_VIEW]: decided.outcome, ...decided.views };
  const texts = textItems.map(item => ({
    item: item.id,
    answers: rows.flatMap(row => row.answers.filter(answer => answer.item === item.id && answer.text !== null && answer.text !== '').map(answer => answer.text!)),
  }));
  if (decided.outcome === 'insufficient') {
    return {
      document: {
        algorithm: RELEASE_ALGORITHM,
        disclosure: JOINT_RULE_VERSION,
        outcome: 'insufficient',
        insufficient: 'below_minimum',
        views,
        cells: [],
        texts: texts.map(({ item }) => ({ item, available: false })),
      },
      texts: [],
    };
  }

  const viewsOfCell = (fixed: Readonly<Record<string, string | null>>) => {
    const dims = Object.keys(fixed).sort();
    if (dims.length === 0) return [TOTAL_VIEW];
    return plan.views.filter(view => view.groupBy.length === dims.length && view.groupBy.every(code => dims.includes(code))).map(view => view.key);
  };
  const released: ReleasedCell[] = cells
    .map(cell => ({ cell, cellViews: viewsOfCell(cell.fixed) }))
    // A subset cell of a pair view that no view of its own shows stays inside the computation.
    .filter(({ cellViews }) => cellViews.length > 0)
    .map(({ cell, cellViews }): ReleasedCell => {
      const total = Object.keys(cell.fixed).length === 0;
      const minimum = decided.minimums[cell.key]!;
      const admitted = total ? input.admitted : cell.admitted ?? null;
      const base = { key: cell.key, views: cellViews, group: cell.fixed, minimum, admitted };
      if (decided.cells[cell.key]?.decision !== 'shown') {
        return { ...base, decision: 'hidden', answered: null, items: {}, composites: {} };
      }
      const inCell = rowsIn(cell, rows);
      const answered = total || (admitted !== null && admitted >= EXACT_PARTICIPATION_FROM) ? { exact: inCell.length } : rangeOf(inCell.length, minimum);
      const itemResults: Record<string, ReleasedItem> = {};
      for (const item of items) {
        const decision = decided.items[item.id]?.[cell.key]?.decision ?? 'hidden';
        itemResults[item.id] = releasedItem(item, decision, figuresOf(item, plan, inCell), plan);
      }
      const composites: Record<string, number | null> = {};
      for (const composite of plan.composites) {
        const shares = composite.items.map((itemId) => {
          const result = itemResults[itemId];
          return result?.decision === 'shown' ? result.bands.find(share => share.value === composite.band)?.percent ?? 0 : null;
        });
        composites[composite.key] = shares.every((share): share is number => share !== null)
          ? roundHalfUp(shares.reduce((sum, share) => sum + share, 0) / shares.length)
          : null;
      }
      return { ...base, decision: 'shown', answered, items: itemResults, composites };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const kept = texts.filter(entry => entry.answers.length >= plan.commentMinimum);
  return {
    document: {
      algorithm: RELEASE_ALGORITHM,
      disclosure: JOINT_RULE_VERSION,
      outcome: 'released',
      insufficient: null,
      views,
      cells: released,
      texts: texts.map(({ item, answers }) => ({ item, available: answers.length >= plan.commentMinimum })),
    },
    texts: kept.flatMap(({ item, answers }) => answers.map(text => ({ item, text }))),
  };
}

/** The Release of a survey nobody may read: the buffer was disposed after 24 months open. */
export function expiredRelease(definition: QuestionnaireDefinition, plan: ReleasePlan): ReleaseDocument {
  return {
    algorithm: RELEASE_ALGORITHM,
    disclosure: JOINT_RULE_VERSION,
    outcome: 'insufficient',
    insufficient: 'expired',
    views: Object.fromEntries([TOTAL_VIEW, ...plan.views.map(view => view.key)].map(key => [key, 'insufficient' as const])),
    cells: [],
    texts: definition.items.filter(item => item.type === 'text' && !item.hidden).map(item => ({ item: item.id, available: false })),
  };
}
