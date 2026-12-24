import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import {
  accommodation, adaptationPlan, adaptationReview, exam, expectedReturn, ohealthAccidentAttestation,
  quotaAssessment, workRestriction,
} from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'occupational-health',
  moves: [
    exam.personId, workRestriction.personId, adaptationPlan.personId, accommodation.personId,
    accommodation.ownerPersonId, expectedReturn.personId,
  ],
  // The underlying attestation, assessment and review evidence keeps its original identity.
  keeps: [adaptationReview.personId, ohealthAccidentAttestation.personId, quotaAssessment.personId],
});

export function registerOccupationalHealthMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
