/**
 * Operation group `continuation` of the `benefits` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/benefits/index.ts`), which lists one line
 * per group.
 */
export { continuationOffers, generateContinuationLetter, onTermination, openContinuation, recordContinuationAnswer } from './continuation';
export { continuationKind } from '../shared';
export { continuationDeadline, onContinuationDeadline } from './continuation';
export { continuationPaymentHistory, continuationWorklist, registerContributionPaymentVerification } from './continuation';
export { continuationReviewInput } from './continuation';
