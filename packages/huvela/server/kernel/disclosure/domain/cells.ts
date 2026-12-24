/**
 * The candidate cells of a set of views: every subset of every view's `groupBy`, for every value
 * combination that a row or an expected group has, with the rows behind each and the people
 * admitted to it. A caller with rows and a plan builds its table with this instead of enumerating
 * cells by hand; `decideTable` then decides them.
 */
import { type CandidateCell, type DisclosureView, cellKey } from './joint';

export interface DisclosureRow {
  /** A key of the row: a sealed row id, or a Person. Distinct rows are distinct contributors. */
  readonly id: string;
  /** The row's value for each dimension; a missing or `null` value is "unknown". */
  readonly group: Readonly<Record<string, string | null>>;
}

/** A group of people known before anyone answered (an admitted cohort), with how many. */
export interface ExpectedGroup {
  readonly group: Readonly<Record<string, string | null>>;
  readonly admitted: number;
}

export interface CellSource {
  readonly views: readonly DisclosureView[];
  readonly rows: readonly DisclosureRow[];
  /** When given, each cell carries its admitted count and expected empty cells are listed. */
  readonly expected?: readonly ExpectedGroup[];
}

function subsetsOf(codes: readonly string[]): string[][] {
  const subsets: string[][] = [];
  for (let mask = 0; mask < 1 << codes.length; mask += 1) subsets.push(codes.filter((_, index) => (mask >> index) & 1));
  return subsets;
}

const project = (group: Readonly<Record<string, string | null>>, codes: readonly string[]) => Object.fromEntries(codes.map(code => [code, group[code] ?? null]));
const fits = (group: Readonly<Record<string, string | null>>, fixed: Readonly<Record<string, string | null>>) => Object.entries(fixed).every(([code, value]) => (group[code] ?? null) === value);

/** The candidate cells of `source`, each keyed by `cellKey` of its values. */
export function candidateCells(source: CellSource): CandidateCell[] {
  const ids = new Set(source.rows.map(row => row.id));
  if (ids.size !== source.rows.length) throw new TypeError('A row id is used twice');
  const patterns = new Map<string, Record<string, string | null>>();
  const groups = [...source.rows.map(row => row.group), ...(source.expected ?? []).map(expected => expected.group)];
  for (const view of [{ key: '', groupBy: [] }, ...source.views]) {
    for (const codes of subsetsOf(view.groupBy)) {
      for (const group of groups) {
        const fixed = project(group, codes);
        const key = cellKey(fixed);
        if (!patterns.has(key)) patterns.set(key, fixed);
      }
      if (codes.length === 0) patterns.set(cellKey({}), {});
    }
  }
  return [...patterns].map(([key, fixed]): CandidateCell => {
    const members = source.rows.filter(row => fits(row.group, fixed)).map(row => row.id);
    if (!source.expected) return { key, fixed, members };
    const admitted = source.expected.filter(expected => fits(expected.group, fixed)).reduce((sum, expected) => sum + expected.admitted, 0);
    return { key, fixed, members, admitted };
  });
}
