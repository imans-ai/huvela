/**
 * The job architecture matrix: Job Families as rows, Job Levels as columns grouped in Career Track
 * bands, and the Jobs of each family and level in their cell. Pure: no Vue, no Nuxt.
 *
 * The comparable rank is display only. It puts tracks side by side as a faint guide and never
 * establishes equal work or equal pay, so nothing here computes from a Job's position in the grid:
 * the matrix only places what the Job catalogue already says.
 */
import type { RegionStatus } from '../../../kernel/screens';
import { CAREER_TRACKS, type CareerTrack, type JobFamilyRow, type JobLevelRow, type JobRow } from './model';

/** A band of consecutive columns on one Career Track. */
export interface MatrixBand {
  readonly track: CareerTrack;
  readonly span: number;
}

/** Families drawn under one family group; `group` is `null` for families without one. */
export interface MatrixRowGroup {
  readonly group: { readonly id: string; readonly name: string } | null;
  readonly families: readonly JobFamilyRow[];
}

export interface JobMatrix {
  /** Track bands over `columns`, in the order of `CAREER_TRACKS`. */
  readonly bands: readonly MatrixBand[];
  /** Active levels, by track then rank in the track. */
  readonly columns: readonly JobLevelRow[];
  /** Families with a group first, each group in the order read; families without a group last. */
  readonly groups: readonly MatrixRowGroup[];
  /** The families of `groups`, flattened: the rows the keyboard walks. */
  readonly rows: readonly JobFamilyRow[];
  /** Jobs whose family or level is not a row or column of the matrix (none, a group, inactive). */
  readonly unplaced: readonly JobRow[];
  readonly cells: ReadonlyMap<string, readonly JobRow[]>;
}

/** One level of a family, for the list by level (the phone and the list twin). */
export interface FamilyLevel {
  readonly level: JobLevelRow;
  readonly jobs: readonly JobRow[];
}

/** One track of a family's list by level. */
export interface FamilyTrack {
  readonly track: CareerTrack;
  readonly levels: readonly FamilyLevel[];
}

export const cellKey = (familyId: string, levelId: string): string => `${familyId}\u0000${levelId}`;

const byTitle = (left: JobRow, right: JobRow) => left.title.localeCompare(right.title) || left.code.localeCompare(right.code);

/** Places active Jobs in the cells of active families (not groups) and active levels. */
export function jobMatrix(input: {
  readonly families: readonly JobFamilyRow[];
  readonly levels: readonly JobLevelRow[];
  readonly jobs: readonly JobRow[];
}): JobMatrix {
  const columns = input.levels
    .filter(level => level.active)
    .sort((left, right) => CAREER_TRACKS.indexOf(left.track) - CAREER_TRACKS.indexOf(right.track) || left.rankInTrack - right.rankInTrack);
  const bands: MatrixBand[] = [];
  for (const level of columns) {
    const last = bands.at(-1);
    if (last?.track === level.track) bands[bands.length - 1] = { track: level.track, span: last.span + 1 };
    else bands.push({ track: level.track, span: 1 });
  }

  const active = input.families.filter(family => family.active);
  const groupsById = new Map(active.filter(family => family.isGroup).map(family => [family.id, family]));
  const families = active.filter(family => !family.isGroup);
  const groups: MatrixRowGroup[] = [];
  for (const group of groupsById.values()) {
    const members = families.filter(family => family.parentId === group.id);
    if (members.length > 0) groups.push({ group: { id: group.id, name: group.name }, families: members });
  }
  const loose = families.filter(family => family.parentId === null || !groupsById.has(family.parentId));
  if (loose.length > 0) groups.push({ group: null, families: loose });
  const rows = groups.flatMap(group => group.families);

  const rowIds = new Set(rows.map(family => family.id));
  const columnIds = new Set(columns.map(level => level.id));
  const cells = new Map<string, JobRow[]>();
  const unplaced: JobRow[] = [];
  for (const job of input.jobs) {
    if (!job.active) continue;
    if (job.familyId === null || job.levelId === null || !rowIds.has(job.familyId) || !columnIds.has(job.levelId)) {
      unplaced.push(job);
      continue;
    }
    const key = cellKey(job.familyId, job.levelId);
    cells.set(key, [...(cells.get(key) ?? []), job]);
  }
  for (const [key, jobs] of cells) cells.set(key, jobs.sort(byTitle));
  return { bands, columns, groups, rows, unplaced: unplaced.sort(byTitle), cells };
}

/** The Jobs of one cell, by title. */
export function jobsIn(matrix: JobMatrix, familyId: string, levelId: string): readonly JobRow[] {
  return matrix.cells.get(cellKey(familyId, levelId)) ?? [];
}

/**
 * The levels the rank guide lines up with `levelId`: those of the same comparable rank, on any
 * track, itself included. A level without a comparable rank lines up with nothing. Display only.
 */
export function alignedLevels(columns: readonly JobLevelRow[], levelId: string | null): ReadonlySet<string> {
  const rank = columns.find(level => level.id === levelId)?.comparableRank ?? null;
  if (rank === null) return new Set();
  return new Set(columns.filter(level => level.comparableRank === rank).map(level => level.id));
}

/** One family's levels by track, with the Jobs at each (an empty level stays, to read "—"). */
export function familyLevels(matrix: JobMatrix, familyId: string): readonly FamilyTrack[] {
  return matrix.bands.map(band => ({
    track: band.track,
    levels: matrix.columns
      .filter(level => level.track === band.track)
      .map(level => ({ level, jobs: jobsIn(matrix, familyId, level.id) })),
  }));
}

/** A focus position: a cell and one of its focus targets (its Job chips, then "Add a Job here"). */
export interface MatrixPoint {
  readonly row: number;
  readonly column: number;
  readonly item: number;
}

/** How many focus targets a cell has; a cell always has one, even when it reads "—". */
export function cellItems(jobCount: number, canAdd: boolean): number {
  return Math.max(jobCount + (canAdd ? 1 : 0), 1);
}

/**
 * Where a key moves the focus in the matrix, or `null` for a key it does not handle. Left and Right
 * go to the next cell's first target; Up and Down walk the targets of a cell and then cross into
 * the cell above or below (Up lands on its last target); Home and End go to the first and last cell
 * of the row. Edges stop the focus.
 */
export function matrixMove(
  point: MatrixPoint,
  key: string,
  shape: { readonly rows: number; readonly columns: number; items(row: number, column: number): number },
): MatrixPoint | null {
  if (shape.rows <= 0 || shape.columns <= 0) return null;
  const items = (row: number, column: number) => Math.max(shape.items(row, column), 1);
  switch (key) {
    case 'ArrowRight':
      return point.column + 1 < shape.columns ? { row: point.row, column: point.column + 1, item: 0 } : point;
    case 'ArrowLeft':
      return point.column > 0 ? { row: point.row, column: point.column - 1, item: 0 } : point;
    case 'ArrowDown':
      if (point.item + 1 < items(point.row, point.column)) return { ...point, item: point.item + 1 };
      return point.row + 1 < shape.rows ? { row: point.row + 1, column: point.column, item: 0 } : point;
    case 'ArrowUp':
      if (point.item > 0) return { ...point, item: point.item - 1 };
      return point.row > 0 ? { row: point.row - 1, column: point.column, item: items(point.row - 1, point.column) - 1 } : point;
    case 'Home':
      return { row: point.row, column: 0, item: 0 };
    case 'End':
      return { row: point.row, column: shape.columns - 1, item: 0 };
    default:
      return null;
  }
}

/**
 * The region state of the matrix from its three reads and what they placed: it needs at least one
 * family row and one level column; Jobs may be none (every cell reads "—").
 */
export function matrixStatus(reads: {
  readonly families: RegionStatus;
  readonly levels: RegionStatus;
  readonly jobs: RegionStatus;
}, matrix: Pick<JobMatrix, 'rows' | 'columns'> | null): RegionStatus {
  const all = [reads.families, reads.levels, reads.jobs];
  for (const status of ['no-access', 'error', 'not-found', 'loading'] as const) {
    if (all.includes(status)) return status;
  }
  return matrix === null || matrix.rows.length === 0 || matrix.columns.length === 0 ? 'empty' : 'ready';
}
