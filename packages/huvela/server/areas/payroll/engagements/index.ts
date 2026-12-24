/**
 * Operation group `engagements` of the `payroll` area, server side: Processor Engagements per Legal
 * Entity and Processor Codes per engagement. Re-exported by the area's entry point.
 */
export { codesOn, engagementFor, engagements, processorCodes, saveEngagement, saveProcessorCodes } from './engagements';
export type { EngagementView, ProcessorCodeView, SaveEngagementInput } from './engagements';
export { ENGAGEMENT_KINDS } from './schema';
export type { EngagementKind } from './schema';
export * as payrollEngagementsInputs from './inputs';
