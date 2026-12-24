/**
 * Operation group `late-inputs` of the `payroll` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/payroll/index.ts`), which lists one line per
 * group.
 */
export { decideLateInput, lateCorrectionSource, lateInputs, openSupplementaryRun, registerLateInputEvidence } from './late-inputs';
export { registerBenefitDifferenceReview } from './benefit-difference';
export type { DecideLateInput, LateInputView } from './late-inputs';
export * as payrollLateInputSchemas from './inputs';
