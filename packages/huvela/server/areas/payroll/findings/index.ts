/**
 * Operation group `findings` of the `payroll` area, server side: Payroll Findings computed when
 * read, waivers, and the check registry (`registerFindingCheck`, composition only). Re-exported by
 * the area's entry point.
 */
export { runFindings, waiveFinding } from './findings';
export type { FindingView, FindingsView } from './findings';
export { baseFindingChecks } from './domain/checks';
export { FINDING_PHASES, findingChecks, registerFindingCheck } from './ports';
export type { FindingCheck, FindingContext, FindingDraft, FindingPhase, FindingSeverity } from './ports';
export * as payrollFindingsInputs from './inputs';
