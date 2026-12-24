/**
 * Operation group `recorders` of the `timeclock` area, server side (ADR 0040): Recorders and their
 * Recorder Classification, re-exported by the area's entry point.
 *
 * - `recorders(ctx, {})`: every Recorder with its classification label (never a claim it does not
 *   hold) and chain head, for `/huvela/time/recorders`.
 * - `saveRecorder(ctx, { id?, legalEntityId, establishmentId?, kind, name, classification?, externalIdentity?, backing? })`:
 *   adds an external Recorder or renames one; a `rep_a` names the collective agreement clause that
 *   authorises it (`backing`), confirmed by the source composition registers
 *   (`registerRecorderBackingSource`); `closeRecorder(ctx, { recorderId, reason? })` closes
 *   one (a built-in Recorder's place is then free for a new Recorder with its own sequence).
 * - `recorderOptions(ctx, { legalEntityId, establishmentId? })`: what the form offers there (the
 *   pack's classifications and the agreement clauses a `rep_a` may name).
 * - The port `timeclock.recorder` (`recorderPort`, in `ports.ts`): classification, the built-in
 *   Recorder's scope, the precision of files, and the raw files of external Recorders (parse and
 *   serialise per layout version).
 *
 * Hidden: the find-or-create of the built-in Recorder inside the punching command, the pack's
 * defaults when it has no implementation, and the rule that a new built-in Recorder in Brazil is
 * `managerial` while no Program Registration is complete (the repository ships none).
 */
export { closeRecorder, recorderOptions, recorders, saveRecorder } from './recorders';
export type { RecorderOptions, RecorderView, SaveRecorderInput } from './recorders';
export { recorderKind } from './kinds';
export { RECORDER_KINDS, RECORDER_STATES } from './schema';
export type { RecorderKind, RecorderState } from './schema';
export { registerRecorders } from './registration';
export { registerRecorderBackingCandidates, registerRecorderBackingSource } from './ports';
export { KIOSK_PUNCH, bindKiosk, journalKioskRevocation, kioskLastMarks, punchAtKiosk, setKioskPin } from './kiosk';
export { acknowledgeKioskStatement, kioskStatement, offerKioskStatement } from './kiosk-statements';
export * as kioskInputs from './kiosk-inputs';
export type {
  RecorderBacking, RecorderBackingAnswer, RecorderBackingCandidate, RecorderBackingCandidates, RecorderBackingQuestion, RecorderBackingSource,
} from './ports';
export type { RecorderBackingRef } from './schema';
export * as recorderInputs from './inputs';
