import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { assessmentsInputs, recordFeedbackSession } from '../../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/professional/applications/[applicationId]/sessions — records that a Feedback Session happened. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.feedbackSessionInput,
  operation: recordFeedbackSession,
  status: 201,
});
