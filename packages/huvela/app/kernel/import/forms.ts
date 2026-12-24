/**
 * The pure part of the import screens: what the routes under `/api/huvela/ui/import/` answer (client
 * code never imports server code, so the shapes are mirrored here), the copy key of an issue, the
 * badge of a state, and the CSV files the screens let a user download (templates and row results).
 * No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export type RunState = 'draft' | 'validating' | 'validated' | 'committing' | 'committed' | 'failed' | 'reverted';
export type RunMode = 'initial_load' | 'changes';
export type RowAction = 'create' | 'update' | 'unchanged';
export type PreviewFilter = 'all' | 'issues' | 'create' | 'update' | 'unchanged';

export const RUN_MODES: readonly RunMode[] = ['initial_load', 'changes'];
export const PREVIEW_FILTERS: readonly PreviewFilter[] = ['all', 'issues', 'create', 'update', 'unchanged'];
/** States in which a background job is working on the run: the run page polls while one lasts. */
export const WORKING_STATES: readonly RunState[] = ['validating', 'committing'];

export interface Counts {
  readonly rows: number;
  readonly create: number;
  readonly update: number;
  readonly unchanged: number;
  readonly errors: number;
  readonly warnings: number;
}

export interface DisposalView {
  readonly due: string;
  readonly disposedAt: string | null;
  readonly overdue: boolean;
}

export interface RunFailure {
  readonly stage: 'validation' | 'commit';
  readonly code: string;
  readonly i18nKey: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly sheet: string | null;
  readonly line: number | null;
  readonly fileName: string | null;
}

export interface RunSummary {
  readonly id: string;
  readonly state: RunState;
  readonly mode: RunMode;
  readonly cutoverDate: string;
  readonly createdAt: string;
  readonly fileNames: readonly string[];
  readonly counts: Counts;
  readonly disposal: DisposalView;
  readonly version: number;
  readonly failure: RunFailure | null;
}

export interface MappingProblem {
  readonly code: 'unknown_column' | 'mapped_twice' | 'required_unmapped' | 'no_sheet' | 'mode_not_accepted';
  readonly column: string | null;
}

/** Up to three values of a header in the file; withheld from anyone but the uploader where it may hold personal data. */
export interface HeaderSample {
  readonly values: readonly string[];
  readonly withheld: 'not_uploader' | null;
}

export interface RunFileView {
  readonly name: string;
  readonly sizeBytes: number;
  readonly encoding: string;
  readonly rowCount: number;
  readonly header: readonly string[];
  readonly sheet: string | null;
  readonly columns: readonly (string | null)[];
  readonly problems: readonly MappingProblem[];
  /** One per header while the run can be mapped; `null` otherwise. */
  readonly samples?: readonly HeaderSample[] | null;
}

export interface RunView extends RunSummary {
  readonly startedBy: string;
  readonly committedBy: string | null;
  readonly endedAt: string | null;
  readonly files: readonly RunFileView[];
  readonly failure: RunFailure | null;
  readonly createdRecords: number;
  readonly can: { readonly map: boolean; readonly validate: boolean; readonly commit: boolean; readonly revert: boolean };
}

export interface SheetColumn {
  readonly code: string;
  readonly headerKey: string;
  readonly type: string;
  readonly required: boolean;
  readonly dataClass: string | null;
  readonly options?: readonly string[] | null;
}

export interface SheetTemplate {
  readonly code: string;
  readonly module: string;
  readonly labelKey: string;
  readonly dependsOn: readonly string[];
  readonly modes: readonly RunMode[];
  readonly matchKeys: readonly string[];
  readonly fixedLayout?: true;
  readonly columns: readonly SheetColumn[];
}

export interface RowIssue {
  readonly column: string | null;
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface PreviewRow {
  readonly position: number;
  readonly line: number;
  readonly fileName: string;
  readonly action: RowAction | null;
  readonly issues: readonly RowIssue[];
  readonly values: Readonly<Record<string, string | null>>;
  readonly changes: Readonly<Record<string, { readonly from: string | null; readonly to: string | null }>> | null;
  readonly hidden: readonly string[];
}

/** How many staged rows of a sheet carry an issue of one code. */
export interface ProblemCount {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly count: number;
}

export interface PreviewSheet {
  readonly code: string;
  readonly labelKey: string;
  readonly counts: Counts;
  readonly columns: readonly SheetColumn[];
  readonly problems: readonly ProblemCount[];
}

export interface Preview {
  readonly runId: string;
  readonly disposed: boolean;
  readonly sheets: readonly PreviewSheet[];
  readonly sheet: string | null;
  readonly rows: readonly PreviewRow[];
  readonly nextCursor: number | null;
}

/** The new-run form: the route's shape apart from the files, which the form reads itself. */
export const startRunSchema = z.object({
  mode: z.enum(['initial_load', 'changes']),
  cutoverDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type StartRunState = z.infer<typeof startRunSchema>;

/** The largest file the server accepts, so the form can say so before uploading. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The copy key of an issue: the owner's own key, or the kernel's. */
export function issueKey(issue: Pick<RowIssue, 'code'>): string {
  return issue.code.startsWith('huvela.') ? issue.code : `huvela.import.issues.${issue.code}`;
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

const STATE_COLORS: Record<RunState, BadgeColor> = {
  draft: 'neutral',
  validating: 'info',
  validated: 'info',
  committing: 'info',
  committed: 'success',
  failed: 'error',
  reverted: 'warning',
};

export const stateColor = (state: RunState): BadgeColor => STATE_COLORS[state];

/** The lanes of the App Shell's job badge (`ImansJobStatusBadge`). */
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

const JOB_STATUSES: Record<RunState, JobStatus> = {
  draft: 'queued',
  validating: 'running',
  validated: 'queued',
  committing: 'running',
  committed: 'done',
  failed: 'failed',
  reverted: 'cancelled',
};

/** A run's state as a job's status: waiting for a person, working in the background, done, failed or undone. */
export const jobStatusOf = (state: RunState): JobStatus => JOB_STATUSES[state];

export const RUN_STATES: readonly RunState[] = ['draft', 'validating', 'validated', 'committing', 'committed', 'failed', 'reverted'];

const ACTION_COLORS: Record<RowAction, BadgeColor> = { create: 'success', update: 'info', unchanged: 'neutral' };

export const actionColor = (action: RowAction): BadgeColor => ACTION_COLORS[action];

/** The mapping the form sends: every file's sheet and columns, one of them changed. */
export function remap(files: readonly RunFileView[], change: { file: number; sheet?: string | null; header?: number; column?: string | null }) {
  return files.map((file, index) => {
    if (index !== change.file) return { sheet: file.sheet, columns: [...file.columns] };
    if (change.sheet !== undefined) return { sheet: change.sheet, columns: file.header.map(() => null) };
    const columns = [...file.columns];
    if (change.header !== undefined) columns[change.header] = change.column ?? null;
    return { sheet: file.sheet, columns };
  });
}

// ---------------------------------------------------------------------------------------------
// CSV files the user downloads

/**
 * A cell that a spreadsheet will not run as a formula: text starting with `=`, `+`, `-`, `@`, a tab
 * or a carriage return is prefixed with an apostrophe (OWASP, "CSV injection"). The values come
 * from customers' files and must never execute on the next person's desktop.
 */
export function safeCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** One CSV line: cells made safe, quoted when they hold the delimiter, a quote or a line break. */
export function csvLine(cells: readonly (string | number | null | undefined)[]): string {
  return cells.map((cell) => {
    const text = safeCell(cell);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',');
}

/** A whole CSV document: a byte-order mark (so spreadsheets read UTF-8) and CRLF lines. */
export function csvDocument(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return `\uFEFF${rows.map(csvLine).join('\r\n')}\r\n`;
}

/** Why a run failed, as one sentence: the recorded reason, with the file and line when a row stopped it. */
export function failureText(failure: RunFailure, t: (key: string, params?: Record<string, string | number>) => string): string {
  const reason = t(failure.i18nKey, { ...failure.params });
  if (failure.line === null) return reason;
  return t('huvela.import.run.failure_row', { file: failure.fileName ?? '', line: failure.line, reason });
}

/** A sheet's template: one header row, each header localised with the stable code in brackets. */
export function templateCsv(sheet: SheetTemplate, header: (key: string) => string): string {
  return csvDocument([sheet.columns.map(column => sheet.fixedLayout ? column.code : `${header(column.headerKey)} [${column.code}]`)]);
}

/** The rows of a sheet with their results, for the user to fix their file: line, action, issues, cells. */
export function resultsCsv(input: {
  columns: readonly SheetColumn[];
  rows: readonly PreviewRow[];
  header: (key: string) => string;
  labels: { line: string; action: string; issues: string };
  action: (action: RowAction) => string;
  issue: (issue: RowIssue) => string;
}): string {
  const head = [input.labels.line, input.labels.action, input.labels.issues, ...input.columns.map(column => `${input.header(column.headerKey)} [${column.code}]`)];
  const body = input.rows.map(row => [
    row.line,
    row.action ? input.action(row.action) : '',
    row.issues.map(input.issue).join('; '),
    ...input.columns.map(column => row.values[column.code] ?? ''),
  ]);
  return csvDocument([head, ...body]);
}

/** Bytes as base64, in chunks small enough for `btoa`. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}
