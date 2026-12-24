import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, recordClassification } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/classifications — a registered professional records the classification in a country. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.apply',
  input: assessmentsInputs.classificationInput,
  operation: recordClassification,
  status: 201,
});
