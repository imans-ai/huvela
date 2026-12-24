/**
 * The suppression lattice (ADR 0009, ADR 0063): which cells of a table of counts may be shown when
 * any cell may be asked for, as a filter, a group of a breakdown or a total. Moved here from the
 * questionnaire engine; `aggregateCollection` (identified and `rater_group` Collections) calls it.
 * A sealed Release uses the joint rule (`joint.ts`) instead.
 *
 * A cell is a set of Respondents described by a value, or "any value", for each of the
 * collection's dimensions (the group attributes the area gave at admission). Every count the
 * engine could ever show is a cell of one lattice: the combinations of every dimension's values
 * and "any". The decision is made once over that whole lattice, so a cell gets the same answer
 * whether it is asked as a filter, as a group of a breakdown or as a total, and asking the same
 * thing in another shape does not reveal more.
 *
 * - **Primary suppression:** a cell with fewer than the minimum group size of responses (but more
 *   than none) is hidden.
 * - **Complementary suppression:** for every cell and every dimension it leaves open, the cell
 *   equals the sum of its children along that dimension. If exactly one member of that equation
 *   is hidden, it could be computed from the others, so one more is hidden: the smallest shown
 *   child (the parent when no child can be). This repeats until no equation has exactly one
 *   hidden member.
 *
 * What it does not claim: protection against every linear combination of many released cells
 * (the full cell-suppression problem), nor against a database owner. Free text never enters a
 * breakdown, and anonymous results are released only once the collection is closed (see the
 * entry point), so the counts cannot be differenced over time.
 */

/**
 * Whether a count must be hidden under `minimum`: more than none and fewer than the minimum.
 * `null` hides nothing (an identified collection).
 */
export function belowMinimum(count: number, minimum: number | null): boolean {
  return minimum !== null && count > 0 && count < minimum;
}

/** "Any value" of a dimension in a cell's coordinates. */
export const ANY = 0;
export type Coordinate = string | null | typeof ANY;

/** The responses of one combination of dimension values (`null` is "no value given"). */
export interface Atom {
  readonly values: readonly (string | null)[];
  readonly count: number;
}

export interface SuppressionLattice {
  /** The number of responses in a cell. */
  count(cell: readonly Coordinate[]): number;
  /** Whether a cell with responses must be hidden. An empty cell is never hidden. */
  hidden(cell: readonly Coordinate[]): boolean;
  /** The non-empty cells that fix `pattern`'s values and enumerate its `open` dimensions, in value order. */
  cellsMatching(pattern: readonly Coordinate[], open: readonly number[]): Coordinate[][];
}

const keyOf = (cell: readonly Coordinate[]) => JSON.stringify(cell);

/** Value order of a coordinate: values alphabetically, then "no value". */
function compareCoordinate(a: Coordinate, b: Coordinate): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return String(a) < String(b) ? -1 : 1;
}

/**
 * The lattice of `atoms` over `dimensions` dimensions with minimum group size `minimum`; `null`
 * hides nothing (an identified collection).
 */
export function suppressionLattice(atoms: readonly Atom[], dimensions: number, minimum: number | null): SuppressionLattice {
  const counts = new Map<string, { cell: Coordinate[]; count: number }>();
  const values = Array.from({ length: dimensions }, () => new Set<string | null>());
  for (const atom of atoms) {
    if (atom.values.length !== dimensions) throw new TypeError('An atom has one value per dimension');
    atom.values.forEach((value, dimension) => values[dimension]!.add(value));
    for (let mask = 0; mask < 1 << dimensions; mask += 1) {
      const cell = atom.values.map((value, dimension) => ((mask >> dimension) & 1 ? ANY : value));
      const key = keyOf(cell);
      const entry = counts.get(key);
      if (entry) entry.count += atom.count;
      else counts.set(key, { cell, count: atom.count });
    }
  }

  const hidden = new Set<string>();
  if (minimum !== null) {
    for (const [key, { count }] of counts) if (count > 0 && count < minimum) hidden.add(key);
    let changed = hidden.size > 0;
    while (changed) {
      changed = false;
      for (const [parentKey, { cell, count }] of counts) {
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          if (cell[dimension] !== ANY) continue;
          const children = [...values[dimension]!]
            .map(value => keyOf(cell.map((coordinate, at) => (at === dimension ? value : coordinate))))
            .filter(key => (counts.get(key)?.count ?? 0) > 0);
          const members = [parentKey, ...children];
          if (members.filter(key => hidden.has(key)).length !== 1) continue;
          const shown = children
            .filter(key => !hidden.has(key))
            .sort((a, b) => counts.get(a)!.count - counts.get(b)!.count || (a < b ? -1 : 1));
          const next = shown[0] ?? (hidden.has(parentKey) || count === 0 ? undefined : parentKey);
          if (next === undefined) continue;
          hidden.add(next);
          changed = true;
        }
      }
    }
  }

  return {
    count: cell => counts.get(keyOf(cell))?.count ?? 0,
    hidden: cell => hidden.has(keyOf(cell)),
    cellsMatching(pattern, open) {
      const found: Coordinate[][] = [];
      for (const { cell, count } of counts.values()) {
        if (count === 0) continue;
        const fits = cell.every((coordinate, dimension) => (open.includes(dimension) ? coordinate !== ANY : coordinate === pattern[dimension]));
        if (fits) found.push(cell);
      }
      return found.sort((a, b) => {
        for (const dimension of open) {
          const order = compareCoordinate(a[dimension]!, b[dimension]!);
          if (order !== 0) return order;
        }
        return 0;
      });
    },
  };
}
