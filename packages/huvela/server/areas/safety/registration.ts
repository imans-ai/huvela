import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import {
  safetyAccidentFinding, safetyAccidentReport, safetyAssignmentSlot, safetyAuthorization,
  safetyCommitteeMember, safetyExclusion, safetyInstructionReceipt, safetyPpeIssue,
  safetyPpeSizeProfile, safetyProfessional, safetyReportabilityDecision, safetyReview,
} from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'safety-records',
  moves: [
    safetyAccidentFinding.personId, safetyAssignmentSlot.personId, safetyAuthorization.personId,
    safetyCommitteeMember.personId, safetyExclusion.personId, safetyPpeSizeProfile.personId,
    safetyProfessional.personId, safetyReview.personId,
  ],
  // The filing, reportability decision and hand-over evidence remain as recorded.
  keeps: [safetyAccidentReport.personId, safetyInstructionReceipt.personId, safetyPpeIssue.personId, safetyReportabilityDecision.personId],
});

export function registerSafetyMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
