/**
 * Guidance on the worksheet: the Guideline Matrix, the guideline of one row, the absolute new pay a
 * proposal resolves to, and the row's flags. Pure.
 *
 * - A matrix has rows of performance bands (or one row, `*`) and columns of Range Position bands
 *   (or one column when there is no range); a cell is a minimum, a target and a maximum percent of
 *   the merit component. An `unrated` row is mandatory when bands exist: "no signal" is its own
 *   category. An empty cell means no guideline.
 * - Mode `reference` shows the guideline; `justify` also asks a justification for a proposal
 *   outside the cell.
 * - The guideline's target is prorated by the row's share of the review period; the minimum and
 *   the maximum are not.
 * - Every component is a percent of the current pay, always resolved to one absolute new pay (two
 *   places, half away from zero).
 * - Flags: `below_minimum` and `above_maximum` (the range, from the pay review),
 *   `outside_guideline`, `basis_changed`, `protected_leave` (a person on protected leave, never the
 *   reason), `review_requested`, `signal_contested`. A proposal below the target for a person on
 *   protected leave needs a justification, as does one outside the cell in `justify`. No flag is
 *   derived from a protected field.
 */
import { ZERO, compare, divide, format, isDecimal, minus, parse, plus, times } from '../../structures/domain/decimal';

export const COMPONENTS = ['merit', 'promotion', 'adjustment'] as const;
export type Component = (typeof COMPONENTS)[number];

export const SIGNAL_SOURCES = ['performance', 'planning_band', 'none'] as const;
export type SignalSource = (typeof SIGNAL_SOURCES)[number];

export const MATRIX_MODES = ['reference', 'justify'] as const;
export type MatrixMode = (typeof MATRIX_MODES)[number];

/** The row of someone without a signal. */
export const UNRATED = 'unrated';
/** The one row of a matrix without bands. */
export const ANY_BAND = '*';

export interface MatrixBand {
  readonly code: string;
  readonly label: string;
}

export interface MatrixCell {
  readonly band: string;
  /** 0 for the first Range Position column. */
  readonly column: number;
  readonly min: string;
  readonly target: string;
  readonly max: string;
}

export interface GuidelineMatrix {
  readonly mode: MatrixMode;
  readonly bands: readonly MatrixBand[];
  /** Ascending upper bounds of the Range Position columns (`0.33`, `0.66`); empty: one column. */
  readonly positionBreaks: readonly string[];
  readonly cells: readonly MatrixCell[];
}

export const EMPTY_MATRIX: GuidelineMatrix = { mode: 'reference', bands: [], positionBreaks: [], cells: [] };

export type ComponentPercents = Readonly<Partial<Record<Component, string>>>;

export interface Guideline {
  readonly row: string;
  /** `null` when the matrix has columns and the row has no Range Position. */
  readonly column: number | null;
  readonly cell: { readonly min: string; readonly target: string; readonly max: string } | null;
  /** The target times the proration, two places; `null` without a cell. */
  readonly proratedTarget: string | null;
}

const PERCENT = /^-?\d{1,3}(\.\d{1,4})?$/;

/** The first problem of a matrix, with its field, or `null`. */
export function matrixProblem(matrix: GuidelineMatrix): { readonly rule: string; readonly field: readonly string[] } | null {
  const codes = matrix.bands.map(band => band.code);
  if (new Set(codes).size !== codes.length) return { rule: 'band_duplicate', field: ['matrix', 'bands'] };
  if (codes.length > 0 && !codes.includes(UNRATED)) return { rule: 'unrated_required', field: ['matrix', 'bands'] };
  for (const [index, value] of matrix.positionBreaks.entries()) {
    if (!isDecimal(value)) return { rule: 'break_format', field: ['matrix', 'positionBreaks', String(index)] };
    const previous = matrix.positionBreaks[index - 1];
    if (previous !== undefined && compare(parse(previous), parse(value)) >= 0) return { rule: 'breaks_ascending', field: ['matrix', 'positionBreaks', String(index)] };
  }
  const rows = codes.length > 0 ? codes : [ANY_BAND];
  const seen = new Set<string>();
  for (const [index, cell] of matrix.cells.entries()) {
    const field = ['matrix', 'cells', String(index)];
    if (!rows.includes(cell.band)) return { rule: 'cell_band', field };
    if (!Number.isInteger(cell.column) || cell.column < 0 || cell.column > matrix.positionBreaks.length) return { rule: 'cell_column', field };
    if (![cell.min, cell.target, cell.max].every(value => PERCENT.test(value))) return { rule: 'cell_format', field };
    if (compare(parse(cell.min), parse(cell.target)) > 0 || compare(parse(cell.target), parse(cell.max)) > 0) return { rule: 'cell_order', field };
    const key = `${cell.band}:${cell.column}`;
    if (seen.has(key)) return { rule: 'cell_duplicate', field };
    seen.add(key);
  }
  return null;
}

/** The Range Position column of a position, or `null` when the matrix has columns and there is none. */
export function columnOf(breaks: readonly string[], rangePosition: string | null): number | null {
  if (breaks.length === 0) return 0;
  if (rangePosition === null) return null;
  const position = parse(rangePosition);
  const index = breaks.findIndex(value => compare(position, parse(value)) < 0);
  return index === -1 ? breaks.length : index;
}

/** The guideline of a row: its band (or `unrated`), its column, the cell and the prorated target. */
export function guidelineFor(matrix: GuidelineMatrix, input: { readonly band: string | null; readonly rangePosition: string | null; readonly proration: string }): Guideline {
  const codes = matrix.bands.map(band => band.code);
  const row = codes.length === 0 ? ANY_BAND : input.band !== null && codes.includes(input.band) ? input.band : UNRATED;
  const column = columnOf(matrix.positionBreaks, input.rangePosition);
  const found = column === null ? undefined : matrix.cells.find(cell => cell.band === row && cell.column === column);
  const cell = found ? { min: found.min, target: found.target, max: found.max } : null;
  return { row, column, cell, proratedTarget: cell ? format(times(parse(cell.target), parse(input.proration)), 2) : null };
}

/** The sum of the components, as a percent with four places. */
export function totalPercent(components: ComponentPercents): string {
  return format(COMPONENTS.reduce((sum, key) => {
    const value = components[key];
    return value === undefined ? sum : plus(sum, parse(value));
  }, ZERO), 4);
}

/** The absolute new pay the components resolve to: current × (1 + Σ ÷ 100), two places. */
export function resolveNewPay(current: string, components: ComponentPercents): string {
  return format(plus(parse(current), times(parse(current), parse(totalPercent(components))) / 100n), 2);
}

/** (new − current) ÷ current × 100, two places; `null` for a current pay of zero. */
export function increasePercent(current: string, proposed: string): string | null {
  const ratio = divide(minus(parse(proposed), parse(current)), parse(current));
  return ratio === null ? null : format(ratio * 100n, 2);
}

/** Whether a set of components is well formed: known keys, percents from −100 to 100 with four places at most. */
export function componentsProblem(components: Readonly<Record<string, unknown>>, allowed: readonly Component[]): { readonly rule: string; readonly field: readonly string[] } | null {
  for (const [key, value] of Object.entries(components)) {
    if (!(allowed as readonly string[]).includes(key)) return { rule: 'component_not_in_review', field: ['components', key] };
    if (typeof value !== 'string' || !PERCENT.test(value.trim())) return { rule: 'component_format', field: ['components', key] };
    const parsed = parse(value);
    if (compare(parsed, parse('-100')) < 0 || compare(parsed, parse('100')) > 0) return { rule: 'component_range', field: ['components', key] };
  }
  return null;
}

export const ROW_FLAGS = ['below_minimum', 'above_maximum', 'outside_guideline', 'basis_changed', 'protected_leave', 'review_requested', 'signal_contested'] as const;
export type RowFlag = (typeof ROW_FLAGS)[number];

export interface FlagInput {
  readonly components: ComponentPercents;
  readonly guideline: Guideline;
  readonly mode: MatrixMode;
  readonly justification: string | null;
  /** The pay review's warning codes on the proposal (`below_minimum`, `above_maximum`, …). */
  readonly rangeWarnings: readonly string[];
  readonly basisChanged: boolean;
  readonly protectedLeave: boolean;
  readonly reviewRequested: boolean;
  readonly signalContested: boolean;
}

export interface FlagOutcome {
  readonly flags: readonly RowFlag[];
  /** Rules the proposal breaks: it is refused while one holds. */
  readonly errors: readonly string[];
}

/** The flags of a proposed row, and the rules it breaks. */
export function flagsOf(input: FlagInput): FlagOutcome {
  const flags: RowFlag[] = [];
  const errors: string[] = [];
  if (input.rangeWarnings.includes('below_minimum')) flags.push('below_minimum');
  if (input.rangeWarnings.includes('above_maximum')) flags.push('above_maximum');
  const merit = parse(input.components.merit ?? '0');
  const cell = input.guideline.cell;
  const outside = cell !== null && (compare(merit, parse(cell.min)) < 0 || compare(merit, parse(cell.max)) > 0);
  if (outside) flags.push('outside_guideline');
  if (input.basisChanged) flags.push('basis_changed');
  if (input.protectedLeave) flags.push('protected_leave');
  if (input.reviewRequested) flags.push('review_requested');
  if (input.signalContested) flags.push('signal_contested');
  const justified = input.justification !== null && input.justification.trim() !== '';
  if (outside && input.mode === 'justify' && !justified) errors.push('justification_outside_guideline');
  const target = input.guideline.proratedTarget;
  if (input.protectedLeave && target !== null && compare(merit, parse(target)) < 0 && !justified) errors.push('justification_protected_leave');
  return { flags, errors };
}
