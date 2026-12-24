import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, saveReflection } from '../../../../../../areas/assessments';

/** PUT /api/huvela/ui/assessments/results/[resultId]/reflection — saves the viewer's reflection (send `If-Match` when it exists). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.reflectionInput,
  operation: saveReflection,
});
