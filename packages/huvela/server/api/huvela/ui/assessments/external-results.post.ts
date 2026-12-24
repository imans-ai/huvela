import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, recordExternalResult } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/external-results — records a result obtained elsewhere (a summary and a report, no number). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.externalResultInput,
  operation: recordExternalResult,
  status: 201,
});
