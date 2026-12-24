import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, accept } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/applications/[applicationId]/accept — accepts an offer and its notice (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.acceptInput,
  operation: accept,
});
