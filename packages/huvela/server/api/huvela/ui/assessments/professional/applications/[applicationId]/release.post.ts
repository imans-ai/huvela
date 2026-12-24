import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { assessmentsInputs, releaseResult } from '../../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/professional/applications/[applicationId]/release — releases a result after its Feedback Session. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.applicationInput,
  operation: releaseResult,
});
