/**
 * Operation group `results` of the `payroll` area, server side (level 1): Result Versions returned
 * as documents, the matching queue with quarantine, the population variances and acceptance.
 * Re-exported by the area's entry point.
 *
 * - Commands: `receiveResult`, `confirmStatementMatch` (`confirm | assign | quarantine | dismiss`),
 *   `decideVariance`, `acceptResult` (which makes the `ready` Pay Statements), `heldFile`.
 * - Query: `runResults` (versions, queue, variances, what blocks acceptance; the amount comparison
 *   is `unavailable` at level 1, never zero).
 * - Events `payroll.result.received.v1` and `payroll.result.accepted.v1`.
 *
 * Hidden: the proposal by Registration Number in the file name, the frozen set it reads, the held
 * bytes and when they are cleared, the reconciliation that keeps the variances in step.
 */
export { acceptResult, confirmStatementMatch, decideVariance, heldFile, receiveResult, runResults } from './results';
export { actuals } from './actuals';
export { payrollCostCapability, payrollCostClosedThrough, payrollCostFacts } from './analytics';
export { resultSheet } from './import-sheet';
export type { ActualLine, ActualsView } from './actuals';
export type { ControlTotal, ReturnedLine } from './structured';
export type { DecideMatchInput, MatchAction, MatchView, ReceiveResultInput, ReceiveResultView, ReceivedFile, ResultVersionView, VarianceView } from './results';
export { ACCEPTANCE_BLOCKERS, defaultKind, proposeByName } from './domain/matching';
export type { AcceptanceBlocker } from './domain/matching';
export { payrollMatchKind, payrollResultKind, resultAccepted, resultReceived } from './kinds';
export { registerPayrollResults } from './registration';
export { MATCH_STATES, RESULT_STATES, STATEMENT_KINDS, VARIANCE_KINDS, VARIANCE_RESOLUTIONS } from './schema';
export type { MatchBasis, MatchState, ResultState, StatementKind, VarianceKind, VarianceResolution } from './schema';
export * as payrollResultsInputs from './inputs';
export { paidDeductionSets } from './paid-deductions';
