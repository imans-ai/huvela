/**
 * Operation group `programming` of the `time-off` area, server side: Brazilian vacation and, later,
 * Collective Absences and Blackout Periods. Re-exported by the area's entry point
 * (`server/areas/time-off/index.ts`).
 *
 * - Commands: `programVacation` (employer door), `proposeVacation`, `submitVacationProposal`,
 *   `withdrawVacationProposal` (proposal door), `recordProgrammingException`, `confirmProgramming`,
 *   `acceptVacationChoices`, `issueVacationNotice`, `cancelProgramming`; `electThirteenthAdvance`,
 *   `withdrawThirteenthAdvance`; `recordVacationOpening`, `removeVacationOpening`.
 * - Reads: `myVacation`, `vacationOf`, `programmingDetail`, `programmingWorklist`, `vacationRisks`,
 *   `programmingBoard`, `previewProgramming`, `thirteenthAdvance`, `settlement`,
 *   `vacationTerminationCheck`, `vacationOpening`; for the entitlements group's replay,
 *   `vacationAnchor`.
 * - Declared to others: the Request Type `time-off.vacation_proposal`, the notification types, the
 *   due work `time-off.vacationRisk`, the events `time-off.vacation.programmed.v1`,
 *   `time-off.vacation.cancelled.v1`, `time-off.thirteenthAdvance.elected.v1`, the import sheet
 *   `time-off.vacation_opening`, the subject kinds.
 *
 * Hidden: the review's input assembly (calendar, work pattern, parameters, the lot and what else
 * holds it), the gate of levels and override decisions, reservations and their release, the
 * paperwork through the documents kernel, the risk dates. Every Brazilian rule is the Country
 * Pack's (`time-off.vacation` and `time-off.regimes`); money is payroll's.
 */
export {
  acceptVacationChoices, cancelProgramming, confirmProgramming, issueVacationNotice, onProposalResolved, programVacation, proposeVacation,
  recordProgrammingException, submitVacationProposal, vacationProposalType, withdrawVacationProposal,
} from './programming';
export type { ChoicesInput, ExceptionDecision, PeriodInput, ProgramVacationInput, ProgrammingResult, ProposeVacationInput } from './programming';
export { confirmedVacationGrant, myVacation, previewProgramming, programmingBoard, programmingDetail, programmingWorklist, vacationLotFacts, vacationOf, vacationRisks } from './reads';
export type {
  BoardRow, ElectionView, LotView, PeriodView, PreviewInput, ProgrammingDetail, ProgrammingView, RiskItem, RisksView, VacationOfView, Worklist,
} from './reads';
export { electThirteenthAdvance, thirteenthAdvance, withdrawThirteenthAdvance } from './thirteenth';
export type { ElectionResult } from './thirteenth';
export { recordVacationOpening, removeVacationOpening, vacationAnchor, vacationOpening, vacationOpeningSheet } from './opening';
export type { VacationOpeningInput, VacationOpeningView } from './opening';
export { settlement, vacationTerminationCheck } from './settlement';
export type { SettlementView, TerminationVacationCheck } from './settlement';
export { runVacationRisk, scheduleRiskAlerts, scheduleRiskAlertsFor, vacationRiskWork } from './work';
export { thirteenthAdvanceElected, vacationCancelled, vacationProgrammed } from './events';
export { programmingNotificationTypes } from './notices';
export { electionKind, openingKind, programmingKind } from './kinds';
export { DOORS, PROGRAMMING_STATES, RISK_BUCKETS } from './domain/states';
export type { Door, ProgrammingState, RiskBucket } from './domain/states';
export { AGREEMENT_TYPE, NOTICE_TYPE } from './paperwork';
export * as programmingInputs from './inputs';
export * from './collective';
export * from './blackouts';
