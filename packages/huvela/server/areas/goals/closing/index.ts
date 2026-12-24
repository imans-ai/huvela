/**
 * Operation group `closing` of the `goals` area, server side: its commands and queries, re-exported
 * by the area's entry point (`server/areas/goals/index.ts`), which lists one line per group.
 */
export { closeCycle, cycleClosed, reopenGoal, respondToAssessment, submitReview, submitSelfAssessment } from './commands';
export { briefFor, resultsFor } from './reads';
export type { ResultSubject, ResultView, ResultsInput } from './reads';
export { indicatorReadingStream, resultStream } from './streams';
export { assessmentFor, closingWorklist } from './screen';
export * as closingInputs from './inputs';
