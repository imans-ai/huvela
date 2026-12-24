import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, instruments } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/professional/instruments — the instruments with their gates, for a professional who classifies them. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.empty,
  operation: instruments,
});
