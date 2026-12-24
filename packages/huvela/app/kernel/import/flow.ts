/**
 * The pure part of the guided run page: which step a run is on and which it may show, the automatic
 * match of a file's headers to a sheet's columns, the mapping draft, the next row in error, and the
 * connector lines between headers and columns. No Nuxt or Vue runtime import.
 */
import type { RunState } from './forms';

// ---------------------------------------------------------------------------------------------
// Steps

export const RUN_STEPS = ['upload', 'map', 'validate', 'preview', 'commit'] as const;
export type RunStep = (typeof RUN_STEPS)[number];

/** What of a run the steps depend on. */
export interface StepInput {
  readonly state: RunState;
  readonly counts: { readonly rows: number; readonly errors: number };
  readonly can: { readonly map: boolean; readonly commit: boolean };
}

export interface RunSteps {
  /** The step the run's state is on. */
  readonly current: RunStep;
  /** The steps the page may show now: the current one, and earlier or later ones the state allows. */
  readonly reachable: Readonly<Record<RunStep, boolean>>;
}

function currentStep(run: StepInput): RunStep {
  switch (run.state) {
    case 'draft':
      return 'map';
    case 'validating':
      return 'validate';
    case 'validated':
      return run.counts.errors > 0 || run.counts.rows === 0 ? 'validate' : 'preview';
    default:
      return 'commit';
  }
}

/**
 * The step a run is on and the steps it may show. The upload is always behind (a run exists once
 * its files are uploaded); the mapping while the run can be mapped; the validation once it was
 * asked for; the preview once rows are staged; the commit once the run is ready for it or past it.
 */
export function runSteps(run: StepInput): RunSteps {
  const staged = run.state !== 'draft' && run.state !== 'validating' && run.counts.rows > 0;
  const current = currentStep(run);
  return {
    current,
    reachable: {
      upload: true,
      map: run.can.map || current === 'map',
      validate: run.state !== 'draft',
      preview: staged,
      commit: run.can.commit || current === 'commit',
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Mapping

/** A sheet's column as the mapping matches it: its stable code and its header in the reader's language. */
export interface MatchColumn {
  readonly code: string;
  readonly label: string;
}

const BRACKETED = /\[\s*([a-z][a-z0-9_]*)\s*\]\s*$/i;

/** Lower case in the reader's language, no accents, single spaces: how headers are compared. */
export function normaliseHeader(text: string, locale: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase(locale).replace(/[\s_-]+/g, ' ').trim();
}

/**
 * Which column each header feeds, as the server proposes it on upload: by stable code first
 * (`Nome [name]` or a bare `name`), then by the column's localised header, compared without case,
 * accents or extra spaces. A column is fed by one header at most; `null` for a header that feeds
 * nothing.
 */
export function autoMatch(headers: readonly string[], columns: readonly MatchColumn[], locale: string): (string | null)[] {
  const codes = new Set(columns.map(column => column.code));
  const taken = new Set<string>();
  const mapping: (string | null)[] = headers.map(() => null);
  const take = (index: number, code: string | undefined | null) => {
    if (!code || taken.has(code)) return;
    mapping[index] = code;
    taken.add(code);
  };
  headers.forEach((header, index) => {
    const bracketed = BRACKETED.exec(header)?.[1]?.toLowerCase();
    const bare = header.trim().toLowerCase();
    take(index, bracketed && codes.has(bracketed) ? bracketed : codes.has(bare) ? bare : null);
  });
  const byLabel = new Map<string, string>();
  for (const column of columns) {
    if (column.label) byLabel.set(normaliseHeader(column.label, locale), column.code);
    byLabel.set(normaliseHeader(column.code, locale), column.code);
  }
  headers.forEach((header, index) => {
    if (mapping[index] === null) take(index, byLabel.get(normaliseHeader(header.replace(BRACKETED, ''), locale)));
  });
  return mapping;
}

/** The mapping with one header connected to a column (or to nothing); the column leaves any other header. */
export function assignColumn(columns: readonly (string | null)[], header: number, code: string | null): (string | null)[] {
  return columns.map((current, index) => {
    if (index === header) return code;
    return code !== null && current === code ? null : current;
  });
}

/** The required columns no header feeds, in the sheet's order. */
export function missingRequired(columns: readonly (string | null)[], sheet: readonly { readonly code: string; readonly required: boolean }[]): string[] {
  const fed = new Set(columns.filter((code): code is string => code !== null));
  return sheet.filter(column => column.required && !fed.has(column.code)).map(column => column.code);
}

/** Whether two mappings differ (sheet or any header's column). */
export function mappingChanged(a: readonly { sheet: string | null; columns: readonly (string | null)[] }[], b: readonly { sheet: string | null; columns: readonly (string | null)[] }[]): boolean {
  if (a.length !== b.length) return true;
  return a.some((file, index) => {
    const other = b[index];
    return !other || other.sheet !== file.sheet || other.columns.length !== file.columns.length || file.columns.some((code, position) => other.columns[position] !== code);
  });
}

// ---------------------------------------------------------------------------------------------
// Validation

/**
 * The index of the next row in error after `from` (`-1` to start at the top), or `null` when no
 * later row has an error: the page then turns to the next page, or starts again from the top.
 */
export function nextError(rows: readonly { readonly issues: readonly { readonly severity: 'error' | 'warning' }[] }[], from: number): number | null {
  for (let index = Math.max(from + 1, 0); index < rows.length; index += 1) {
    if (rows[index]?.issues.some(issue => issue.severity === 'error')) return index;
  }
  return null;
}

/** Whether a key press asks for the next error: `]` alone, outside a text field. */
export function isNextErrorKey(event: { readonly key: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean }, typing: boolean): boolean {
  return event.key === ']' && !event.ctrlKey && !event.metaKey && !event.altKey && !typing;
}

// ---------------------------------------------------------------------------------------------
// Connector lines

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** An SVG path from a header's right edge to a column's left edge: a horizontal S curve. */
export function connectorPath(from: Point, to: Point): string {
  const bend = Math.max((to.x - from.x) / 2, 8);
  const round = (value: number) => Math.round(value * 10) / 10;
  return `M ${round(from.x)} ${round(from.y)} C ${round(from.x + bend)} ${round(from.y)}, ${round(to.x - bend)} ${round(to.y)}, ${round(to.x)} ${round(to.y)}`;
}

/** The middle of a box's left or right edge, relative to an origin box: where a connector starts or ends. */
export function edgeAnchor(box: { left: number; right: number; top: number; height: number }, origin: { left: number; top: number }, side: 'left' | 'right'): Point {
  return { x: (side === 'left' ? box.left : box.right) - origin.left, y: box.top + box.height / 2 - origin.top };
}
