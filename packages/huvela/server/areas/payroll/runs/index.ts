/**
 * Operation group `runs` of the `payroll` area, server side: the Payroll Run lifecycle (ADR 0052).
 * Re-exported by the area's entry point.
 *
 * - Commands: `openRun`, `refreshInputs`, `submitRun` (freezes the candidate set and opens the
 *   Approval Case; approval, the Period Lock and the package identity are the case's effect),
 *   `cancelRun`. Closing a run is the `statements` group's.
 * - Queries: `runBoard`, `runDetail`, `runKinds`, `inputSet` (lines by person, through the access
 *   module), `runPerson`.
 * - The Request Type `payroll.run_approval` (`runApprovalType`): one stage of holders of the
 *   payroll approver profile, excluding every preparer of the revision (`excludedPersons`), and its
 *   effect `approveRevision`.
 * - The payroll approver reference profile (`payroll.payroll_approver`) and the payroll codes added
 *   to the payroll analyst and administrator profiles, in the group's `defaults.ts`.
 *
 * Hidden: the order submit → approve → lock → package; the revision checks of every source; who
 * prepared a revision; the pack's Run Kinds and deadline dataset.
 */
export { cancelRun, calendarPortFor, inputSet, openRun, refreshInputs, runBoard, runDetail, runKinds, runPerson, submitRun } from './runs';
export type { InputLineView, InputPersonView, InputSetView, OpenRunInput, RunBoardRow, RunDetail, RunPersonView } from './runs';
export { approveRevision, runApprovalType } from './approval';
export { registerPayrollRuns } from './registration';
export { packageIssued, runApproved, runRefused } from './events';
export { DEADLINE_STATES, PAYMENT_STATES, PUBLICATION_STATES, RUN_STATES, canMove, closeBlockers } from './domain/lifecycle';
export type { DeadlineState, PaymentState, PublicationState, RunState } from './domain/lifecycle';
export type { RunView } from './store';
export { RUN_APPROVAL_REQUEST, RUN_BOARD_PAGE, payrollRunKind, runPage } from './kinds';
export { payrollPeriods } from './periods';
export * as payrollRunsInputs from './inputs';
export { individualRunSource, registerIndividualRunFacts, requestIndividualRun, requestVacationRunFromProgramming, vacationRunReference } from './individual';
export { payrollQuantitiesPort } from './ports';
export type { IndividualRunFacts, IndividualRunRequest } from './individual';
