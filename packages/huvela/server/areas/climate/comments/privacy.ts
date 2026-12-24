import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { climateRound } from '../rounds/schema';
import { climateCommentReview, climateCommentReviewers } from './schema';

// No per-person export or erase for comment text: no author key exists. The questionnaire
// kernel holds originals for 180 days; Climate keeps reviewed renditions with the Release.
export const privacy = [
  {
    activity: 'climate.comment_review',
    purposeKey: 'huvela.climateComments.privacyReview',
    dataClasses: ['employment'],
    tables: [climateCommentReview],
    legalBasis: 'legitimate_interest',
    retention: 'climate.survey_design',
  },
  {
    activity: 'climate.comment_reviewers',
    purposeKey: 'huvela.climateComments.privacyReviewers',
    dataClasses: ['directory'],
    tables: [climateCommentReviewers, climateRound],
    legalBasis: 'legitimate_interest',
    retention: 'climate.survey_design',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
