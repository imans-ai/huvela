/**
 * Sample values of an uploaded file's headers and the problem counts of a run's staged rows, for the
 * mapping and validation screens. Pure.
 *
 * Samples are the file's own cells, read back while the run can still be mapped. Who sees them
 * follows the Data Classes of the sheet's columns (ADR 0018):
 *
 * - The person who uploaded the file sees every header's samples: they hold the file already.
 * - Anyone else sees the samples of a header mapped to a column that carries no Data Class. A
 *   header mapped to a classified column, or not mapped at all (its content is unknown), is
 *   withheld with its reason.
 */
import type { RowIssue } from './columns';
import type { ColumnMapping, MappingColumn } from './mapping';

/** How many values a header shows, and how long each may be. */
export const SAMPLE_COUNT = 3;
export const SAMPLE_LENGTH = 60;

export interface HeaderSample {
  /** Up to three non-empty values of the header, in file order; empty when withheld. */
  readonly values: readonly string[];
  /** Why the values are not shown; `null` when they are. */
  readonly withheld: 'not_uploader' | null;
}

export interface SampleInput {
  readonly header: readonly string[];
  readonly mapping: ColumnMapping;
  /** The sheet's columns with their Data Class; none when the file feeds no sheet. */
  readonly columns: readonly (MappingColumn & { readonly dataClass: string | null })[];
  /** The file's data rows, cells in header order. */
  readonly rows: readonly { readonly cells: readonly string[] }[];
  /** The viewer is the person who started the run. */
  readonly uploader: boolean;
}

const cut = (text: string) => (text.length > SAMPLE_LENGTH ? `${text.slice(0, SAMPLE_LENGTH - 1)}…` : text);

/** Each header's samples, in header order. */
export function headerSamples(input: SampleInput): HeaderSample[] {
  return input.header.map((_, index) => {
    const code = input.mapping[index] ?? null;
    const column = code === null ? undefined : input.columns.find(item => item.code === code);
    const open = input.uploader || (column !== undefined && column.dataClass === null);
    if (!open) return { values: [], withheld: 'not_uploader' };
    const values: string[] = [];
    for (const row of input.rows) {
      const cell = row.cells[index]?.trim() ?? '';
      if (cell !== '') values.push(cut(cell));
      if (values.length === SAMPLE_COUNT) break;
    }
    return { values, withheld: null };
  });
}

/** How many staged rows of a sheet carry an issue of one code. */
export interface ProblemCount {
  readonly code: string;
  /** `error` when any row carries it as an error. */
  readonly severity: RowIssue['severity'];
  readonly count: number;
}

/** The problem counts of staged rows, by code: most frequent first, then by code. */
export function problemCounts(rows: readonly { readonly issues: readonly RowIssue[] }[]): ProblemCount[] {
  const found = new Map<string, { severity: RowIssue['severity']; count: number }>();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const issue of row.issues) {
      const entry = found.get(issue.code) ?? { severity: issue.severity, count: 0 };
      if (issue.severity === 'error') entry.severity = 'error';
      if (!seen.has(issue.code)) entry.count += 1;
      seen.add(issue.code);
      found.set(issue.code, entry);
    }
  }
  return [...found.entries()]
    .map(([code, entry]) => ({ code, severity: entry.severity, count: entry.count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}
