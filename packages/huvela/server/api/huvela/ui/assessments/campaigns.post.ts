import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, offer } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/campaigns — offers an instrument to a list of people. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.offerInput,
  operation: offer,
  status: 201,
});
