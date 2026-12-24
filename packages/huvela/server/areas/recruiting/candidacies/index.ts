/**
 * Operation group `candidacies` of the `recruiting` area, server side (ADR 0071, ADR 0072, ADR
 * 0073), re-exported by the area's entry point.
 *
 * Commands: `addCandidacy` (an existing Person, or a new one through the Person Source
 * `recruiting.candidate` once its duplicate proposals were seen: `candidateDuplicates`),
 * `moveCandidacy`, `closeCandidacy`, `reopenCandidacy`, `recordWithdrawal`, `addNote`,
 * `retractNote`, `recordPastHire`; the flags `holdCandidacy`, `releaseHold`,
 * `setWaitingForCandidate`; `bulk` (move, close, hold and release, waiting, prepare Messages, tags,
 * over up to 500 Candidacies, each item reported, with a preflight that writes nothing).
 *
 * Queries: `board`, `candidacyList`, `candidacy`, `personHistory`, `myCandidacies` (For me),
 * `toReview` (the hiring manager's lens). The board, the list and the record carry each active
 * Candidacy's flags and its stage clock (business days in the stage against the stage's expected
 * days, paused while a flag is up), computed when read.
 *
 * Due work: `recruiting.dailyDigest`, one per owner per day (the lead recruiter), with the
 * Notification type `recruiting.daily_digest`: how many Candidacies wait past their clock.
 *
 * Access: Grants for `huvela.recruiting.view` reach the Candidacies of the Openings inside them (a
 * confidential Opening's only with a Grant for confidential Openings) and read as recruiters; the
 * hiring team reaches its Openings' Candidacies through the Involvement Rule
 * `recruiting.candidacy_team`, each role with its classes; the reach source `recruiting.candidacy`
 * gives the people area one row per Candidacy of an ordinary Opening, which recruiting's
 * capabilities travel through (and only through). Writes need `huvela.recruiting.manage` inside a
 * Grant; notes need a team role. The role projection (`domain/model.ts`, `sightOf`) narrows every
 * read: hiring managers and interviewers never see contacts, tags, Messages, close notes or
 * earlier Candidacies, and the name and CV only once the identity is revealed.
 *
 * Privacy: the selection record `recruiting.selection`, one record instance per Candidacy; a closed
 * Candidacy's purpose ends after its 90-day operational window, without touching the Person's
 * other Candidacies; export and erase handlers.
 *
 * Ports: `registerAdvanceDecisions` (guard 2, answered by the evaluation group),
 * `registerCandidateContacts` (answered by the people area's contacts from the composition root).
 *
 * Events `recruiting.candidacy.created.v1`, `.closed.v1`, `.reopened.v1`, never for a confidential
 * Opening.
 *
 * Hidden: the guards, the reach and the projections, the operational window, the submissions'
 * snapshots, the merge fold, the calendar behind the clocks, the per-item transactions of a bulk
 * call.
 */
export {
  CANDIDACY_ORIGINS, CANDIDACY_STATES, CLOSE_INITIATORS, NOTE_VISIBILITIES, TRANSITION_EVENTS, VIEWER_ROLES, WITHDRAWAL_MEANS, closeCheck, identityRevealed,
  mayWriteNote, moveCheck, ownStatus, reopenCheck, sightOf,
} from './domain/model';
export type { CandidacyOrigin, CandidacyState, CloseInitiator, NoteVisibility, OwnStatus, Sight, TransitionEvent, ViewerRole, WithdrawalMeans } from './domain/model';
export { MAX_HOLD_REASON, PAUSE_KINDS, holdCheck, releaseCheck, stageClock, waitingCheck } from './domain/clocks';
export type { PauseKind, PauseSpan, StageClockValue } from './domain/clocks';
export { BULK_ACTIONS, MAX_BULK_ITEMS, bulkCounts, bulkListProblem } from './domain/bulk';
export type { BulkAction, BulkCounts, BulkItemReport, BulkOutcome } from './domain/bulk';
export {
  addCandidacy, candidateDuplicates, closeCandidacy, moveCandidacy, recordPastHire, recordWithdrawal, reopenCandidacy, addNote, retractNote, writeCandidacy, writeClose,
  writeMove, writePastHire,
} from './candidacies';
export type { AddCandidacyInput, CandidacyResult, MoveResult, NewCandidate, NoteResult, WriteOptions } from './candidacies';
export { holdCandidacy, releaseHold, setWaitingForCandidate, writeHold, writeRelease, writeWaiting } from './flags';
export type { FlagOptions, FlagsResult, HoldInput } from './flags';
export { bulk, writeBulk } from './bulk';
export type { BulkInput, BulkItem, BulkResult } from './bulk';
export type { StageClock } from './clocks';
export { dailyDigestType } from './digest';
export { board, candidacy, candidacyList, myCandidacies, personHistory, toReview } from './reads';
export type {
  BoardStage, BoardView, CandidacyAction, CandidacyCard, CandidacyDetail, CandidacyFlags, CandidacyLine, CandidacyListFilter, CloseReasonChoice, EarlierCandidacy,
  NoteView, OwnCandidacy, TransitionView,
} from './reads';
export { candidacyReachSource } from './access';
export { candidateHolders, selectionHistoryTab } from './roles';
export { repointCandidates } from './merge';
export { CANDIDACY_REACH, CANDIDATE_SOURCE, SELECTION_ACTIVITY, SELECTION_HISTORY_TAB, bulkOperationKind, candidacyKind, dailyDigestWork, digestKind } from './kinds';
export { candidacyClosed, candidacyCreated, candidacyReopened } from './events';
export { candidacyTeamRule, registerCandidacies } from './registration';
export * as candidaciesInputs from './inputs';
export { recordAccommodation, recordCorrection, recordEligibilityDeclaration, recordReconsideration, selectionRecord } from './selection-record';
export { applyInternally, decideRequirementFlags } from './applications';
