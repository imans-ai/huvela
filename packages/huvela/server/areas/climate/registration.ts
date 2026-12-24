import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { climateCommentReviewers, climateRound, climateRoundAudience } from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'climate-rounds',
  // Preserve the opener, frozen audience and the named reviewers of sealed comments.
  keeps: [climateRound.openedByPersonId, climateRoundAudience.personId, climateCommentReviewers.personIds],
});

export function registerClimateMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
