/**
 * Server entry point of the `import` kernel module (ADR 0018): Import Runs, staged rows and the
 * registry of sheets other modules register. The module's only public surface (ADR 0010).
 *
 * An area registers a sheet from its composition file and gets everything else:
 *
 * - `registerSheet({ code, module, labelKey, columns, matchKeys, dependsOn?, modes?, validate?, plan,
 *   undo? })`. Columns carry a stable code, a type, a Data Class, whether they are required and a
 *   localised header key; a password or Host User column is refused. `plan(ctx, rows, context)`
 *   returns, per row, `create` or `update` with a `commandStep(...)` of the owner's own command, or
 *   `unchanged`, or the row's issues (`planRows` turns the owner's typed refusals into issues and
 *   `classifyRow` compares a row with existing records by match key). Commands carry
 *   `context.origin` (`{ importRunId }`) as the origin of the Timeline rows they write.
 * - Commands: `startRun(ctx, { files, mode, cutoverDate, historyCompleteSince?, labels? })`,
 *   `mapColumns`, `validateRun` (queues the job `huvela.import.validate`), `commitRun` (queues
 *   `huvela.import.commit`; all or
 *   nothing; a second commit is refused), `revertRun` (only while nothing else has touched what the
 *   run created). Each takes the version last read.
 * - Queries: `listRuns` (one page, by state, mode, sheet, day started and file name), `getRun`,
 *   `previewRun(ctx, { runId, sheet?, cursor?, filter?, issue? })` (values projected by the viewer's
 *   Data Classes, column by column; each sheet with its problem counts by issue code), `listSheets`
 *   (for templates). `getRun` gives, while a run can be mapped, three sample values per header,
 *   withheld from anyone but the uploader where the header may hold personal data.
 * - Opening State coverage: a committed `initial_load` run carries `historyCompleteSince` (declared
 *   at the start, the cutover by default) for the Legal Entities its rows were about;
 *   `historyCompleteSince(ctx, { legalEntityIds })` gives the latest such day, which the Population
 *   Spine reads to say that history before it is unavailable.
 *
 * Hidden: the parser seam (CSV today; a workbook adapter later behind the same seam), the upload
 * limits and encodings, staging and issue collection, dependency order and cycles, duplicate match
 * keys, the commit in one transaction and its failure report, what "nothing else touched it" means
 * (the owner's version check), private storage of the files and their keys, the content hash, and
 * disposal of files and staged rows thirty days after the run by due work (overdue shown at read
 * time). Never exposed: a way to write a table directly, a partial commit, storage keys, staged
 * values to a viewer whose Grant lacks the column's Data Class.
 */
export { COLUMN_TYPES } from './domain/columns';
export type { CellValue, ColumnType, RowIssue, SheetColumn } from './domain/columns';
export { classifyRow } from './domain/plan';
export type { Classification, ExistingRecord, FieldChange } from './domain/plan';
export { UPLOAD_LIMITS, parseUpload } from './domain/parser';
export type { HeaderSample, ProblemCount } from './domain/samples';
export { ROW_ACTIONS, RUN_MODES, RUN_STATES } from './schema';
export type { Counts, CreatedRecord, FieldChangeText, RecordRef, RowAction, RunCounts, RunFailure, RunMode, RunState } from './schema';
export { commandStep, planRows, registerSheet } from './sheets';
export type { CommandStep, RowPlan, RowSubject, SheetContext, SheetDefinition, StagedRow } from './sheets';
// `runValidation` and `runCommit` do the jobs' work inline, for demo seeds of modules that register
// sheets.
export {
  COMMIT_JOB, PREVIEW_FILTERS, RETENTION_DAYS, VALIDATE_JOB, commitRun, getRun, historyCompleteSince, listRuns, listSheets, mapColumns, previewRun,
  revertRun, runCommit, runValidation, startRun, validateRun,
} from './runs';
export type {
  DisposalView, MapColumnsInput, MappingProblem, Preview, PreviewColumn, PreviewFilter, PreviewInput, PreviewRow, PreviewSheet, RunFileView,
  RunListInput, RunSummary, RunView, SheetTemplate, StartRunInput, UploadedFile,
} from './runs';
export { registerImport, registerImportJobs } from './registration';
export * as importInputs from './inputs';
