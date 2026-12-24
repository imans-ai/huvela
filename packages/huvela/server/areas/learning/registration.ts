import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import {
  learningActivityResult, learningAssignment, learningAttendance, learningEnrolment, learningExemption,
  learningFollowup, learningHolding, learningInstructor, learningMentoringProgramme, learningMentoringSignup,
  learningPathEnrolment, learningPlayerAccess, learningQuizAttempt, learningRecognition, learningRequest,
  learningRetraining, learningSessionMember, learningTrainingRecord,
} from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'learning',
  moves: [
    learningAssignment.personId, learningEnrolment.personId, learningExemption.personId, learningFollowup.personId,
    learningHolding.personId, learningInstructor.personId, learningMentoringProgramme.ownerPersonId,
    learningMentoringSignup.personId, learningPathEnrolment.personId, learningRecognition.personId,
    learningRequest.personId, learningRetraining.personId, learningSessionMember.personId,
  ],
  // Do not rewrite attendance, assessment, player access or completion evidence.
  keeps: [
    learningActivityResult.personId, learningAttendance.personId, learningPlayerAccess.personId,
    learningQuizAttempt.personId, learningTrainingRecord.personId,
  ],
});

export function registerLearningMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
