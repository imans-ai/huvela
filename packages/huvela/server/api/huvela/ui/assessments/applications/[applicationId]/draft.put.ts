import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, saveDraft } from '../../../../../../areas/assessments';

/** PUT /api/huvela/ui/assessments/applications/[applicationId]/draft — saves the unsent answers. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.draftInput,
  operation: saveDraft,
});
