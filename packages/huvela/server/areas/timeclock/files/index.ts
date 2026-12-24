/**
 * Operation group `files` of the `timeclock` area, server side, re-exported by the area's entry
 * point: the raw files of external Recorders, the attribution of the marks they bring, acquisition
 * completeness, and the raw marks export.
 *
 * - `importRecorderFile(ctx, { recorderId, file })` → `{ sourceFile, replayed }`: keeps the bytes,
 *   reads them through the pack's `timeclock.recorder` port (layout and version from the file) and
 *   queues the job that journals them (`FILE_IMPORT_JOB`; `fileImportJob` is its handler). The same
 *   file again is a no-op; an overlapping file journals only what is new.
 * - `sourceFiles(ctx, { recorderId })`, `sourceFileContent(ctx, { sourceFileId })`: a Recorder's
 *   files with their import, and one file byte for byte.
 * - `attributionInbox(ctx, { recorderId?, limit? })`: imported marks no relationship matched, one
 *   entry per Recorder and worker identifier. `attributePunch(ctx, { journalId, relationshipId,
 *   reason })` attributes them and keeps the decision, so the Recorder's next file matches that
 *   identifier by itself.
 * - `acquisition(ctx, { establishmentId? | recorderId?, from, to })`: per Recorder and day,
 *   `complete`, `waiting`, `gap`, `not_due` or `direct`, with the clock's missing numbers.
 * - `exportRawFile(ctx, { recorderId, from, to })` → a CSV in Huvela's own layout, labelled as not an
 *   AFD, logged by the access module.
 * - Events `timeclock.import.completed.v1` (`importCompleted`) and `timeclock.punch.attributed.v1`
 *   (`punchAttributed`); the journal's `punches` read includes attributed marks.
 *
 * Hidden: storage keys, the content hash, re-reading the stored bytes in the job, the foreign
 * numbers already journalled, enrolments and their dates, the legal zone of an attributed mark,
 * duplicate taps in a file, Period Impacts of an attribution, and the failure path of the job.
 */
export { exportRawFile } from './raw-export';
export { recoverSequence } from './recovery';
export { saveProgramRegistration, programRegistrations, programRegistrationSettings } from './programs';
export { inspectionAfdFiles } from './inspection';
export type { RawFile } from './raw-export';
export { RAW_MARKS_LAYOUT } from './domain/raw-marks';
export { FILE_IMPORT_JOB, MAX_FILE_BYTES, fileImportJob, importRecorderFile, journalSourceFile, runFileImport, sourceFileContent, sourceFiles } from './imports';
export type { FileImportView, ImportReceipt, ImportRecorderFileInput, SourceFileView } from './imports';
export type { FileCollector, ParsedRecorderFile, RecorderFileContent, RecorderFileContext, RecorderFileProblem, RecorderFileRecord, WorkerIdentifier } from './ports';
export { attributePunch, attributionInbox, seedDemoAttributions } from './attribution';
export type { Attribution, AttributionInbox, AttributionInboxItem, AttributePunchInput, WaitingReason } from './attribution';
export { MAX_ACQUISITION_DAYS, acquisition } from './acquisition';
export type { AcquisitionDay, AcquisitionState, AcquisitionView, RecorderAcquisition, SequenceGap } from './acquisition';
export { importCompleted, punchAttributed } from './events';
export { sourceFileKind } from './kinds';
export { FILE_IMPORT_STATES } from './schema';
export type { FileImportFailure, FileImportState, FileWarning } from './schema';
export { registerFiles } from './registration';
export * as fileInputs from './inputs';
