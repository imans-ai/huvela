/**
 * Operation group `reviews` of the `compensation` area, server side (ADR 0061, ADR 0062, ADR 0175):
 * turn a budgeted Compensation Review into approved, individually landed Movements and keep the
 * evidence. Re-exported by the area's entry point.
 *
 * Commands
 * - Set-up and running: `saveReview`, `launchReview` (freezes the population, funds the pools,
 *   issues the planners' area Grants), `rebudget`, `reassign`, `closeReview`, `cancelReview`.
 * - Planning: `propose`, `submitSheet`, `returnSheet`; calibration: `startCalibration`,
 *   `calibrate`; `submitPackage` (Decision Packages per Legal Entity).
 * - Landing: `release(ctx, { rowIds })`, `markCommunicated`, `resolveStaleRow`.
 * - Reconciliation: `reconcileReview`, `resolveReconciliationItem`.
 * - Pay-review Requests: `fileReviewRequest`, `convertReviewRequest`.
 *
 * Queries
 * - `previewPopulation`, `listReviews`, `getReview`, `reviewRows`, `reviewLetters`,
 *   `reviewRequests`; for planners `worksheet` and `myWorksheets`.
 * - `reviewOutcome(ctx, { relationshipId, reviewId })` for other areas: amounts only once landed.
 *
 * Registered from composition: the population kind `compensation.review_assignment`
 * (`reviewAssignment`), the Request Type and authority kind `compensation.decision_package`
 * (`decisionPackageRequestType`, `decisionPackageAuthority`), the reactions
 * `onReviewAuthorityEnded` and `onMovementForReviews`, and `registerCompensationReviews`.
 *
 * Ports (in `./ports.ts`): `performanceSignal`, `goalResults`, `leaveFacts`, each answering
 * `unsupported` with no implementation registered; events
 * `reviewLaunched`, `reviewClosed`, `decisionPackageApproved`.
 *
 * Hidden: eligibility and proration, freezing and reconciliation, budget arithmetic and the
 * roll-up, guidance from the matrix and the flags, self-exclusion (nobody plans their own row), the
 * review Grants, the package split for its deciders, release and stale handling, letters.
 */
export {
  decisionPackageApproved, goalResults, leaveFacts, performanceSignal, registerGoalResults, registerLeaveFacts, registerPerformanceSignal, registerReviewReleaseCutOff, reviewClosed, reviewLaunched,
} from './ports';
export type { GoalResult, GoalResultsPort, LeaveFactsPort, PerformanceSignal, PerformanceSignalPort, PortAnswer } from './ports';
export { ELIGIBILITY_REASONS, ELIGIBLE_KINDS } from './domain/eligibility';
export type { EligibilityReason, EligibilityRules, EligibleKind } from './domain/eligibility';
export { FUNDING_METHODS, OVER_BUDGET_MODES } from './domain/budget';
export type { FundingMethod, Meter, OverBudgetMode } from './domain/budget';
export { COMPONENTS, MATRIX_MODES, ROW_FLAGS, SIGNAL_SOURCES } from './domain/guidance';
export type { Component, ComponentPercents, GuidelineMatrix, MatrixCell, RowFlag, SignalSource } from './domain/guidance';
export { RECONCILIATION_KINDS } from './domain/reconcile';
export type { ReconciliationKind } from './domain/reconcile';
export { LANDING_STATES, PACKAGE_STATES, REVIEW_STATES, SHEET_STATES } from './schema';
export type { Baseline, LandingState, PackageState, ProposalGuidance, ReviewFunding, ReviewSettings, ReviewState, SheetState } from './schema';
export { cancelReview, closeReview, launchReview, previewPopulation, reassign, rebudget, saveReview, splitBudget } from './setup';
export { exportWorksheet, reviewProposalSheet } from './spreadsheet';
export type { BudgetUnitInput, PopulationPreview, PreviewRow, ReassignInput, ReviewSaved, SaveReviewInput } from './setup';
export { calibrate, propose, returnSheet, seedReviewAdjustments, startCalibration, submitSheet } from './planning';
export type { CalibrateInput, ProposalView, ProposeInput } from './planning';
export { DECISION_PACKAGE, decisionPackageAuthority, decisionPackageRequestType, replaceStaleOutcome, submitPackage } from './packages';
export type { SubmitPackageResult, SubmittedPackage } from './packages';
export { markCommunicated, onAuthorityEnded as onReviewAuthorityEnded, release, resolveStaleRow } from './landing';
export type { ReleasedRow, StaleResolution } from './landing';
export { onMovementForReviews, reconcileReview, resolveReconciliationItem } from './reconciliation';
export type { ResolveItemInput } from './reconciliation';
export { REQUEST_REASONS, convertReviewRequest, fileReviewRequest, reviewRequests } from './requests';
export type { ConvertRequestInput, FileRequestInput, PayReviewRequestView, RequestReason } from './requests';
export { getReview, listReviews, myWorksheets, reviewLetters, reviewOutcome, reviewRows, worksheet } from './reads';
export type {
  BudgetUnitView, LetterView, PackageView, PoolView, ReconciliationItemView, ReviewDetail, ReviewOutcome, ReviewRowView, ReviewSummary, WorksheetView,
} from './reads';
export { LETTER_DOCUMENT_TYPE } from './letters';
export { PLANNER_PROFILE, REVIEW_ASSIGNMENT } from './kinds';
export { registerCompensationReviews, reviewAssignment } from './registration';
export * as compensationReviewsInputs from './inputs';
