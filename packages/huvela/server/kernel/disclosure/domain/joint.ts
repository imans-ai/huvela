/**
 * The joint rule (ADR 0130; options of ADR 0161): one decision per cell of a table that is released
 * once and together, for every viewer.
 *
 * The rule, with the numbers the reasons use:
 *
 * 1. A cell's minimum is the largest of the family's, the caller's, its fixed dimensions' and its
 *    own (`minimumOf`), never below 3.
 * 2. A cell with fewer contributors than its minimum is hidden (`below_minimum`); an empty cell is
 *    hidden and looks the same. A cell known to be empty before anyone answered (`admitted: 0`)
 *    is hidden too but never counts as a hidden member of an equation: everyone knows it is 0.
 * 3. For every cell and every dimension it leaves open whose children are in the table, the cell
 *    is the sum of its children (the children must partition it; anything else is refused).
 * 3b. Set differences: for two shown cells A and B, the contributors in A and not in B, and in B
 *    and not in A, are each none or at least the larger of their minimums; otherwise the cell
 *    with the higher minimum, then the smaller one, is hidden (`set_difference`). Cells with the
 *    same contributors share one decision under the larger minimum.
 * 4. No equation keeps exactly one hidden member: the smallest shown child is hidden, else the
 *    parent (`complementary`).
 * 5. Where the parent is shown, its hidden children together reach the largest of their
 *    minimums; otherwise the next smallest shown child is hidden, else the parent (`hidden_mass`).
 * 5b. Per item, where the parent is shown, the substantive answers of its hidden children do not
 *    all fall in one band; otherwise another sibling is hidden, else the parent (`one_band`).
 * 6. Repeat to a fixed point. Ties are broken by count, then by the cell's key.
 * 7. Visibility run only: a view with more than half of its non-empty cells hidden is
 *    insufficient, and so is every view that contains its dimensions; cells that only those views
 *    release are withdrawn (`view_insufficient`) and the run starts again without them.
 * 8. A hidden total makes the whole table `insufficient`: every cell and item is then hidden.
 *
 * The runs, in order: visibility of cells; then, for each item, visibility per item over the
 * contributors who gave it a substantive answer, seeded with the hidden cells; then, when the
 * table asks for detail, detail per item with the detail minimum as threshold, seeded with the
 * hidden item cells, where a cell that fails becomes `band_only` (the three bands, no exact
 * figures) and an equation must not leave exactly one non-exact member. 3b, 5 and the exactness
 * check apply in every run; 5b in the per-item and detail runs, the only runs that release bands.
 *
 * Two points this file adds, both only ever hiding more:
 *
 * - **Exactness check.** After each fixed point, the released equations are solved exactly; a
 *   hidden cell fixed by a combination of several equations (a bridge between two groups of
 *   hidden cells, which a free pair of dimensions produces) makes the smallest shown
 *   cell of one of its equations hidden (`recoverable`), and the run goes on.
 * - **ADR 0161 options**, off unless asked: `dominance` (the largest contributor above 50% of the
 *   cell's absolute total, or the two largest above 75%) and `membershipChange` (a cell of fewer
 *   than twenty contributors whose contributors differ from the previous release's by one to its
 *   minimum less one) hide a cell in the visibility run, as primary suppression.
 *
 * What it does not claim (ADR 0161 item 5): protection against background knowledge, a database
 * owner, outside data or bounds narrower than a cell's minimum. It is preliminary suppression; a
 * statistical review gates any Release beyond the total and the hierarchy.
 */
import { MEMBERSHIP_CHANGE_BOUND, dominates } from './aggregate';
import { fixedUnknowns } from './exactness';
import { type MinimumSources, minimumOf } from './minimum';

/** The version stored with a decision, so that a past Release says which rule made it. */
export const JOINT_RULE_VERSION = 'disclosure.joint.v1';

/** A cell with fewer contributors than this is checked by the membership-change rule (ADR 0161). */

/** The contributors of a cell: their keys (distinct Persons, or sealed rows), or only their number. */
export type Members = readonly string[] | number;

export interface CandidateCell {
  /** Unique in the table; `cellKey(fixed)` when the caller has no key of its own. */
  readonly key: string;
  /** The value of each dimension the cell fixes (`null`: unknown); every other dimension is open. */
  readonly fixed: Readonly<Record<string, string | null>>;
  readonly members: Members;
  /** People known to be in the cell before anyone answered; `0` is a cell known to be empty. */
  readonly admitted?: number;
  /** A minimum for this cell alone; it can only raise the cell's. */
  readonly minimum?: number;
}

export interface DisclosureDimension {
  readonly code: string;
  /** The dimension's own minimum; a cell that fixes it takes it when it is larger. */
  readonly minimum?: number;
}

/** A breakdown that is released: its cells fix exactly `groupBy`; the total is implicit. */
export interface DisclosureView {
  readonly key: string;
  readonly groupBy: readonly string[];
}

/** An item answered by the contributors: the band of each substantive answer, by member key. */
export interface DisclosureItem {
  readonly key: string;
  readonly bands: Readonly<Record<string, string>>;
}

export interface DisclosureTable {
  readonly minimum: MinimumSources;
  readonly dimensions: readonly DisclosureDimension[];
  /** When given, every cell must belong to one of them, and rule 7 applies. */
  readonly views?: readonly DisclosureView[];
  readonly cells: readonly CandidateCell[];
  readonly items?: readonly DisclosureItem[];
  /** The detail minimum (10 for surveys): below it an item cell is `band_only`. */
  readonly detailMinimum?: number;
  /** ADR 0161: each member's contribution to the cell's sum (money). */
  readonly dominance?: { readonly contributions: Readonly<Record<string, number>> };
  /** ADR 0161: each cell's members in the previous release, by cell key. */
  readonly membershipChange?: { readonly previous: Readonly<Record<string, readonly string[]>> };
}

export type HiddenReason
  = | 'below_minimum'
    | 'set_difference'
    | 'complementary'
    | 'hidden_mass'
    | 'one_band'
    | 'recoverable'
    | 'dominance'
    | 'membership_change'
    | 'view_insufficient'
    | 'cell_hidden'
    | 'table_insufficient';

export type BandOnlyReason
  = | 'below_detail_minimum'
    | 'set_difference'
    | 'complementary'
    | 'hidden_mass'
    | 'one_band'
    | 'recoverable';

export type CellDecision
  = | { readonly decision: 'shown'; readonly reason: null }
    | { readonly decision: 'hidden'; readonly reason: HiddenReason }
    | { readonly decision: 'band_only'; readonly reason: BandOnlyReason };

export type Outcome = 'released' | 'insufficient';

export interface DisclosureResult {
  readonly algorithm: typeof JOINT_RULE_VERSION;
  readonly outcome: Outcome;
  /** Visibility of each cell, by key: `shown` or `hidden`. */
  readonly cells: Readonly<Record<string, CellDecision>>;
  /** For each item, the decision of each cell, by item key then cell key. */
  readonly items: Readonly<Record<string, Readonly<Record<string, CellDecision>>>>;
  readonly views: Readonly<Record<string, Outcome>>;
  /** The minimum that applied to each cell. */
  readonly minimums: Readonly<Record<string, number>>;
}

/** The key of a cell that fixes `fixed`: the same for the same values in any order. */
export function cellKey(fixed: Readonly<Record<string, string | null>>): string {
  return JSON.stringify(Object.keys(fixed).sort().map(code => [code, fixed[code] ?? null]));
}

interface Cell {
  readonly key: string;
  readonly canonical: string;
  readonly dims: readonly string[];
  readonly fixed: Readonly<Record<string, string | null>>;
  readonly set: ReadonlySet<string> | null;
  readonly count: number;
  readonly minimum: number;
  readonly admitted: number | null;
  readonly knownEmpty: boolean;
}

interface Equation {
  readonly parent: Cell;
  readonly children: readonly Cell[];
}

/** One cell as a run sees it: its contributors for that run and the threshold it must reach. */
interface RunCell {
  readonly cell: Cell;
  readonly set: ReadonlySet<string> | null;
  readonly count: number;
  readonly threshold: number;
  readonly bands: ReadonlySet<string> | null;
}

type RunReason = Exclude<HiddenReason, 'dominance' | 'membership_change' | 'view_insufficient' | 'cell_hidden' | 'table_insufficient'> | 'below_detail_minimum';

function refuse(message: string): never {
  throw new TypeError(message);
}

const byOrder = (a: Cell, b: Cell) => a.dims.length - b.dims.length || (a.canonical < b.canonical ? -1 : a.canonical > b.canonical ? 1 : 0);

function prepare(table: DisclosureTable): Cell[] {
  const dimensionMinimum = new Map<string, number | undefined>();
  for (const dimension of table.dimensions) {
    if (dimensionMinimum.has(dimension.code)) refuse(`The dimension ${dimension.code} is declared twice`);
    dimensionMinimum.set(dimension.code, dimension.minimum);
  }
  const keys = new Set<string>();
  const canonicals = new Set<string>();
  const cells = table.cells.map((input): Cell => {
    if (keys.has(input.key)) refuse(`The cell key ${input.key} is used twice`);
    keys.add(input.key);
    const dims = Object.keys(input.fixed).sort();
    for (const code of dims) if (!dimensionMinimum.has(code)) refuse(`The cell ${input.key} fixes ${code}, which is not a dimension of the table`);
    const canonical = cellKey(input.fixed);
    if (canonicals.has(canonical)) refuse(`Two cells fix the same values: ${canonical}`);
    canonicals.add(canonical);
    let set: ReadonlySet<string> | null = null;
    let count: number;
    if (typeof input.members === 'number') {
      if (!Number.isInteger(input.members) || input.members < 0) refuse(`The cell ${input.key} has a count that is not a whole number`);
      count = input.members;
    }
    else {
      set = new Set(input.members);
      if (set.size !== input.members.length) refuse(`The cell ${input.key} names a member twice`);
      count = set.size;
    }
    const admitted = input.admitted ?? null;
    if (admitted !== null && (!Number.isInteger(admitted) || admitted < count)) refuse(`The cell ${input.key} has more members than admitted people`);
    const minimum = minimumOf({
      ...table.minimum,
      dimensions: [...(table.minimum.dimensions ?? []), ...dims.map(code => dimensionMinimum.get(code)), input.minimum],
    });
    return { key: input.key, canonical, dims, fixed: input.fixed, set, count, minimum, admitted, knownEmpty: admitted === 0 };
  });
  return cells.sort(byOrder);
}

/** The equations among `cells`: each parent with its children along one open dimension. */
function equationsOf(cells: readonly Cell[]): Equation[] {
  const byCanonical = new Map(cells.map(cell => [cell.canonical, cell]));
  const groups = new Map<string, { parent: Cell; children: Cell[] }>();
  for (const cell of cells) {
    for (const dimension of cell.dims) {
      const rest: Record<string, string | null> = {};
      for (const code of cell.dims) if (code !== dimension) rest[code] = cell.fixed[code] ?? null;
      const parent = byCanonical.get(cellKey(rest));
      if (!parent) continue;
      const groupKey = `${parent.canonical}|${dimension}`;
      const group = groups.get(groupKey);
      if (group) group.children.push(cell);
      else groups.set(groupKey, { parent, children: [cell] });
    }
  }
  const equations: Equation[] = [];
  for (const { parent, children } of groups.values()) {
    const sum = children.reduce((total, child) => total + child.count, 0);
    if (sum !== parent.count) refuse(`The children of ${parent.key} do not add up to it`);
    if (parent.set && children.every(child => child.set)) {
      const union = new Set<string>();
      for (const child of children) {
        for (const member of child.set!) {
          if (!parent.set.has(member)) refuse(`A member of ${child.key} is not in ${parent.key}`);
          union.add(member);
        }
      }
      if (union.size !== parent.count) refuse(`The children of ${parent.key} overlap`);
    }
    equations.push({ parent, children: [...children].sort(byOrder) });
  }
  return equations.sort((a, b) => byOrder(a.parent, b.parent) || byOrder(a.children[0]!, b.children[0]!));
}

const smallestFirst = (a: RunCell, b: RunCell) => a.count - b.count || byOrder(a.cell, b.cell);

function differenceSize(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let size = 0;
  for (const member of a) if (!b.has(member)) size += 1;
  return size;
}

/**
 * One run of the rule to its fixed point: the cells it makes non-exact (hidden, or band-only in
 * the detail run), with the reason, starting from `seeds`.
 */
function run(
  cells: readonly RunCell[],
  equations: readonly Equation[],
  seeds: ReadonlyMap<string, string>,
  primary: RunReason,
  extra: (cell: RunCell) => string | null,
): Map<string, string> {
  const out = new Map<string, string>(seeds);
  const byKey = new Map(cells.map(cell => [cell.cell.key, cell]));
  const at = (cell: Cell) => byKey.get(cell.key)!;
  const isOut = (cell: RunCell) => out.has(cell.cell.key);
  const counted = (cell: RunCell) => isOut(cell) && !cell.cell.knownEmpty;
  let changed = false;
  const mark = (cell: RunCell, reason: string) => {
    if (out.has(cell.cell.key)) return;
    out.set(cell.cell.key, reason);
    changed = true;
  };

  // Cells with the same contributors share one decision under the largest minimum.
  const twins = new Map<string, RunCell[]>();
  for (const cell of cells) {
    if (!cell.set) continue;
    const signature = JSON.stringify([...cell.set].sort());
    const list = twins.get(signature);
    if (list) list.push(cell);
    else twins.set(signature, [cell]);
  }
  // Cells with the same contributors and the same admitted people (a nested dimension's cell and
  // its pair cell): equal for a reader who knows the structure, whatever the run counts. Cells
  // that only happen to have the same contributors are not known to be equal.
  const structuralTwins = new Map<string, RunCell[]>();
  for (const cell of cells) {
    if (!cell.cell.set) continue;
    const signature = JSON.stringify([[...cell.cell.set].sort(), cell.cell.admitted]);
    const list = structuralTwins.get(signature);
    if (list) list.push(cell);
    else structuralTwins.set(signature, [cell]);
  }
  const threshold = new Map(cells.map(cell => [cell.cell.key, cell.threshold]));
  for (const list of twins.values()) {
    const largest = Math.max(...list.map(cell => cell.threshold));
    for (const cell of list) threshold.set(cell.cell.key, largest);
  }
  const thresholdOf = (cell: RunCell) => threshold.get(cell.cell.key)!;

  for (const cell of cells) {
    if (isOut(cell)) continue;
    if (cell.count < thresholdOf(cell)) mark(cell, primary);
    else {
      const reason = extra(cell);
      if (reason) mark(cell, reason);
    }
  }

  const hideOne = (shownChildren: readonly RunCell[], parent: RunCell, reason: RunReason) => {
    const next = [...shownChildren].sort(smallestFirst)[0];
    if (next) mark(next, reason);
    else if (!isOut(parent)) mark(parent, reason);
  };

  const pass = () => {
    for (const list of twins.values()) {
      const reason = list.map(cell => out.get(cell.cell.key)).find(value => value !== undefined);
      if (reason === undefined) continue;
      for (const cell of list) mark(cell, 'set_difference');
    }

    for (const equation of equations) {
      const parent = at(equation.parent);
      const children = equation.children.map(at);
      const shownChildren = () => children.filter(child => !isOut(child));
      const hiddenMembers = [parent, ...children].filter(counted);
      if (hiddenMembers.length === 1) {
        hideOne(shownChildren(), parent, 'complementary');
        continue;
      }
      if (isOut(parent)) continue;
      const hiddenChildren = children.filter(counted);
      if (hiddenChildren.length === 0) continue;
      const mass = hiddenChildren.reduce((total, child) => total + child.count, 0);
      const needed = Math.max(...hiddenChildren.map(thresholdOf));
      if (mass < needed) {
        hideOne(shownChildren(), parent, 'hidden_mass');
        continue;
      }
      if (hiddenChildren.some(child => child.bands === null)) continue;
      const bands = new Set<string>();
      for (const child of hiddenChildren) for (const band of child.bands!) bands.add(band);
      if (bands.size === 1) hideOne(shownChildren(), parent, 'one_band');
    }

    // The cell with the higher minimum, then the smaller one, then the earlier key.
    const victimOf = (a: RunCell, b: RunCell) => {
      if (thresholdOf(a) !== thresholdOf(b)) return thresholdOf(a) > thresholdOf(b) ? a : b;
      return smallestFirst(a, b) <= 0 ? a : b;
    };
    const shownWithSets = cells.filter(cell => cell.set && !isOut(cell));
    for (let i = 0; i < shownWithSets.length; i += 1) {
      const a = shownWithSets[i]!;
      if (isOut(a)) continue;
      for (let j = i + 1; j < shownWithSets.length; j += 1) {
        const b = shownWithSets[j]!;
        if (isOut(b) || isOut(a)) continue;
        const needed = Math.max(thresholdOf(a), thresholdOf(b));
        const aOnly = differenceSize(a.set!, b.set!);
        const bOnly = differenceSize(b.set!, a.set!);
        const unsafe = (aOnly > 0 && aOnly < needed) || (bOnly > 0 && bOnly < needed);
        if (!unsafe) continue;
        mark(victimOf(a, b), 'set_difference');
      }
    }
  };

  const audit = () => {
    const unknowns = cells.filter(counted);
    if (unknowns.length === 0) return;
    const column = new Map(unknowns.map((cell, index) => [cell.cell.key, index]));
    const rows: number[][] = [];
    const rowEquations: (Equation | null)[] = [];
    // Cells with the same contributors are equal, and a reader of the structure knows it.
    for (const list of structuralTwins.values()) {
      const columns = list.flatMap((cell) => {
        const index = column.get(cell.cell.key);
        return index === undefined ? [] : [index];
      });
      for (let next = 1; next < columns.length; next += 1) {
        const row = Array.from({ length: unknowns.length }, () => 0);
        row[columns[0]!] = 1;
        row[columns[next]!] = -1;
        rows.push(row);
        rowEquations.push(null);
      }
    }
    for (const equation of equations) {
      const row = Array.from({ length: unknowns.length }, () => 0);
      let any = false;
      const parentColumn = column.get(equation.parent.key);
      if (parentColumn !== undefined) {
        row[parentColumn] = 1;
        any = true;
      }
      for (const child of equation.children) {
        const childColumn = column.get(child.key);
        if (childColumn === undefined) continue;
        row[childColumn] = -1;
        any = true;
      }
      if (!any) continue;
      rows.push(row);
      rowEquations.push(equation);
    }
    for (const index of fixedUnknowns(rows, unknowns.length)) {
      const recovered = unknowns[index]!;
      const shownIn = (list: readonly Equation[]) => list
        .flatMap(equation => [equation.parent, ...equation.children].map(at))
        .filter(cell => !isOut(cell))
        .sort(smallestFirst);
      const own = rowEquations
        .filter((equation): equation is Equation => equation !== null)
        .filter(equation => equation.parent.key === recovered.cell.key || equation.children.some(child => child.key === recovered.cell.key));
      // A shown cell of the recovered cell's own equations, else any shown cell of the table.
      const victim = shownIn(own)[0] ?? shownIn(equations)[0];
      if (victim) {
        mark(victim, 'recoverable');
        return;
      }
    }
  };

  do {
    changed = false;
    pass();
    if (!changed) audit();
  } while (changed);
  return out;
}

function bandsOf(set: ReadonlySet<string>, item: DisclosureItem): Set<string> {
  const bands = new Set<string>();
  for (const member of set) {
    const band = item.bands[member];
    if (band !== undefined) bands.add(band);
  }
  return bands;
}

function answeredOf(set: ReadonlySet<string>, item: DisclosureItem): Set<string> {
  const answered = new Set<string>();
  for (const member of set) if (item.bands[member] !== undefined) answered.add(member);
  return answered;
}

const shown: CellDecision = { decision: 'shown', reason: null };
const hidden = (reason: HiddenReason): CellDecision => ({ decision: 'hidden', reason });
const bandOnly = (reason: BandOnlyReason): CellDecision => ({ decision: 'band_only', reason });

/** The primary checks of ADR 0161 a table asked for, as a function of a visibility cell. */
function optionsOf(table: DisclosureTable): (cell: RunCell) => string | null {
  const { dominance, membershipChange } = table;
  return (runCell) => {
    const { cell } = runCell;
    if (dominance && cell.set) {
      if (dominates([...cell.set].map(member => dominance.contributions[member] ?? 0))) return 'dominance';
    }
    if (membershipChange && cell.set && cell.count < MEMBERSHIP_CHANGE_BOUND) {
      const previous = membershipChange.previous[cell.key];
      if (previous) {
        const before = new Set(previous);
        const change = differenceSize(cell.set, before) + differenceSize(before, cell.set);
        if (change > 0 && change < cell.minimum) return 'membership_change';
      }
    }
    return null;
  };
}

/**
 * The decision of every cell of `table`, per cell and per item, and the table's outcome. Refuses
 * (`TypeError`) a table it cannot protect: an unknown dimension, two cells with the same values,
 * children that do not partition their parent, a cell outside every view, items or ADR 0161
 * options over cells that give only a count.
 */
export function decideTable(table: DisclosureTable): DisclosureResult {
  const all = prepare(table);
  const items = [...(table.items ?? [])].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (new Set(items.map(item => item.key)).size !== items.length) refuse('An item key is used twice');
  const needsSets = items.length > 0 || table.dominance !== undefined || table.membershipChange !== undefined;
  if (needsSets && all.some(cell => cell.set === null)) refuse('Items, dominance and membership change need the members of every cell');
  if (table.detailMinimum !== undefined && !Number.isInteger(table.detailMinimum)) refuse('The detail minimum is a whole number');

  const views = [...(table.views ?? [])];
  if (new Set(views.map(view => view.key)).size !== views.length) refuse('A view key is used twice');
  const ownersOf = (cell: Cell) => views.filter(view => cell.dims.every(code => view.groupBy.includes(code)));
  if (views.length > 0) {
    for (const cell of all) if (cell.dims.length > 0 && ownersOf(cell).length === 0) refuse(`The cell ${cell.key} belongs to no view`);
  }

  // Visibility, with rule 7: withdraw the cells of insufficient views and start again.
  const options = optionsOf(table);
  const insufficientViews = new Set<string>();
  let released = all;
  let visibility = new Map<string, string>();
  for (;;) {
    const runCells = released.map((cell): RunCell => ({ cell, set: cell.set, count: cell.count, threshold: cell.minimum, bands: null }));
    visibility = run(runCells, equationsOf(released), new Map(), 'below_minimum', options);
    let grew = false;
    for (const view of views) {
      if (insufficientViews.has(view.key) || view.groupBy.length === 0) continue;
      const own = released.filter(cell => cell.dims.length === view.groupBy.length && view.groupBy.every(code => cell.dims.includes(code)));
      const nonEmpty = own.filter(cell => (cell.admitted ?? cell.count) > 0);
      const hiddenCount = nonEmpty.filter(cell => visibility.has(cell.key)).length;
      if (hiddenCount * 2 <= nonEmpty.length) continue;
      for (const other of views) {
        if (view.groupBy.every(code => other.groupBy.includes(code)) && !insufficientViews.has(other.key)) {
          insufficientViews.add(other.key);
          grew = true;
        }
      }
    }
    if (!grew) break;
    released = all.filter(cell => cell.dims.length === 0 || ownersOf(cell).some(view => !insufficientViews.has(view.key)));
  }

  const releasedKeys = new Set(released.map(cell => cell.key));
  const total = all.find(cell => cell.dims.length === 0);
  const insufficient = total !== undefined && visibility.has(total.key);

  const cells: Record<string, CellDecision> = {};
  const minimums: Record<string, number> = {};
  for (const cell of all) {
    minimums[cell.key] = cell.minimum;
    const reason = visibility.get(cell.key) as HiddenReason | undefined;
    if (!releasedKeys.has(cell.key)) cells[cell.key] = hidden('view_insufficient');
    else if (reason) cells[cell.key] = hidden(reason);
    else cells[cell.key] = insufficient ? hidden('table_insufficient') : shown;
  }

  const itemDecisions: Record<string, Record<string, CellDecision>> = {};
  const equations = equationsOf(released);
  for (const item of items) {
    const decisions: Record<string, CellDecision> = {};
    itemDecisions[item.key] = decisions;
    for (const cell of all) if (!releasedKeys.has(cell.key) || insufficient) decisions[cell.key] = hidden('cell_hidden');
    if (insufficient) continue;
    const runCells = released.map((cell): RunCell => {
      const set = answeredOf(cell.set!, item);
      return { cell, set, count: set.size, threshold: cell.minimum, bands: bandsOf(set, item) };
    });
    const seeds = new Map<string, string>();
    for (const cell of released) if (visibility.has(cell.key)) seeds.set(cell.key, 'cell_hidden');
    const perItem = run(runCells, equations, seeds, 'below_minimum', () => null);
    const detailMinimum = table.detailMinimum;
    const detail = detailMinimum === undefined
      ? perItem
      : run(runCells.map(cell => ({ ...cell, threshold: Math.max(detailMinimum, cell.threshold) })), equations, perItem, 'below_detail_minimum', () => null);
    for (const cell of released) {
      const itemReason = perItem.get(cell.key) as HiddenReason | undefined;
      const detailReason = detail.get(cell.key) as BandOnlyReason | undefined;
      if (itemReason) decisions[cell.key] = hidden(itemReason);
      else if (detailReason) decisions[cell.key] = bandOnly(detailReason);
      else decisions[cell.key] = shown;
    }
  }

  const viewOutcomes: Record<string, Outcome> = {};
  for (const view of views) viewOutcomes[view.key] = insufficient || insufficientViews.has(view.key) ? 'insufficient' : 'released';
  return { algorithm: JOINT_RULE_VERSION, outcome: insufficient ? 'insufficient' : 'released', cells, items: itemDecisions, views: viewOutcomes, minimums };
}
