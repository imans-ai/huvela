/**
 * Operation group `quota` of the `occupational-health` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/occupational-health/index.ts`), which lists
 * one line per group.
 */
export { authorizeQuotaReport, concludedQuotaAssessment, quotaAssessmentKind, recordQuotaAssessment } from './operations';
export { quotaWorklist } from './worklist';
