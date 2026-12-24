import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import {
  careerConversation, careerEligibilityException, careerInterestExpression, careerOpportunity,
  careerParticipation, careerProfile, careerProfileRevision, careerPromotionNomination,
} from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'career',
  moves: [
    careerConversation.personId, careerEligibilityException.personId, careerInterestExpression.personId,
    careerOpportunity.hostPersonId, careerParticipation.personId, careerProfile.personId, careerPromotionNomination.personId,
  ],
  // Keep the historical revision and who nominated the worker as recorded.
  keeps: [careerProfileRevision.personId, careerPromotionNomination.nominatorPersonId],
});

export function registerCareerMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
