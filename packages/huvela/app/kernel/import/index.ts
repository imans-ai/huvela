/**
 * Client entry point of the `import` kernel module: the Import Run screens (ADR 0018). Never
 * imports `server/` (ADR 0010); the response types in `./forms` mirror the routes under
 * `/api/huvela/ui/import/`.
 *
 * - Reads: `useImportRuns` (a page of runs for a list state, `RUN_FILTERS`), `useImportRun`,
 *   `useImportSheets`, `useImportPreview`.
 * - Changes: `useStartRun`, `useMapColumns`, `useRunAction(id, 'validate' | 'commit' | 'revert')`.
 * - Downloads: `useTemplateDownload` (one CSV per sheet, localised headers with stable codes) and
 *   `useResultsDownload` (rows with issues, cells safe from formula injection).
 * - Components: `StartRunForm` (the new-run slideover, led by the template download), and the steps
 *   of the run page: `RunMapping` (a `MappingBoard` per file: headers with samples, the sheet's
 *   columns, connector lines, drag or select; saved by the mapping command only), `RunValidation`
 *   (the grid with in-cell markers, the problem bar, "Next error" on `]`) and `RunPreview` (tabs by
 *   planned action, a `DiffPane` per updated row).
 * - Pure helpers of the flow (`./flow`): `runSteps` (the step a run's state is on and those it may
 *   show), `autoMatch`, `assignColumn`, `missingRequired`, `mappingChanged`, `nextError`,
 *   `isNextErrorKey`, `connectorPath`, `edgeAnchor`.
 */
export {
  RUN_FILTERS, useHeaderLabels, useImportPreview, useImportRun, useImportRuns, useImportSheets, useMapColumns, useResultsDownload, useRunAction,
  useStartRun, useTemplateDownload,
} from './queries';
export { RUN_MODES, RUN_STATES, WORKING_STATES, actionColor, failureText, issueKey, jobStatusOf, stateColor } from './forms';
export type {
  Counts, HeaderSample, JobStatus, MappingProblem, Preview, PreviewFilter, PreviewRow, ProblemCount, RowAction, RowIssue, RunFailure, RunFileView, RunMode, RunState,
  RunSummary, RunView, SheetTemplate,
} from './forms';
export { RUN_STEPS, assignColumn, autoMatch, connectorPath, edgeAnchor, isNextErrorKey, mappingChanged, missingRequired, nextError, runSteps } from './flow';
export type { MatchColumn, Point, RunStep, RunSteps, StepInput } from './flow';
export { default as RunMapping } from './RunMapping.vue';
export { default as RunValidation } from './RunValidation.vue';
export { default as RunPreview } from './RunPreview.vue';
export { default as StartRunForm } from './StartRunForm.vue';
