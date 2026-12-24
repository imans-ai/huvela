/**
 * Processing Registry declarations of operation group `reviews` of the `performance` area, which
 * also covers the review rows of the `cycles` group:
 *
 * - `performance.reviews`: reviews and results: the review with its pins, raters, identified
 *   answers (stored by the questionnaire engine under its own declaration), Conclusions, result
 *   versions with their Explanations, Result Documents (the documents kernel's), acknowledgements
 *   and replies (Data Class `performance`, the pins `employment`, who acted `directory`). Default
 *   basis: legitimate interest with a documented assessment; never consent. Kept with the personnel
 *   record of the relationship (the labour-records rule of the Country Pack). The export returns
 *   every result version with its Computed Value and Explanation; the erase handler deletes the
 *   reviews of the Legal Entity disposed of.
 *
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { performanceCycle, performanceReview } from '../cycles/schema';
import { eraseReviews, exportReviews } from './records';
import { performanceConclusion, performanceResultContest, performanceResultUse, performanceResultVersion, performanceReviewGoalSnapshot, performanceReviewRater } from './schema';

export const privacy = [
  {
    activity: 'performance.reviews',
    purposeKey: 'huvela.performance.privacy.reviews',
    dataClasses: ['performance', 'employment', 'directory'],
    tables: [performanceCycle, performanceReview, performanceReviewRater, performanceReviewGoalSnapshot, performanceConclusion, performanceResultVersion, performanceResultContest, performanceResultUse],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportReviews,
    erase: eraseReviews,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
