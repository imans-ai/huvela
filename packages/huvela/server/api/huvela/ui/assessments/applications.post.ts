import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, start } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/applications — starts an Application from the catalogue, accepting its notice. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.startInput,
  operation: start,
  status: 201,
});
