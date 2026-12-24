import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { benefitsContinuationOffer, benefitsEligibilityException, benefitsEnrolment, benefitsTransportDeclaration } from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'benefits',
  // Operational subjects follow the relationship, whose ID does not change.
  moves: [benefitsContinuationOffer.personId, benefitsEnrolment.personId],
  // Keep immutable eligibility decisions and signed transport declarations as recorded.
  keeps: [benefitsEligibilityException.personId, benefitsTransportDeclaration.personId],
});

export function registerBenefitsMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
