import { requestTreatment, treatmentInputSchemas } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/worktime/treatments — a time specialist treats a day: applied at once with a reason, a disregard goes to a second holder. */
export default defineHuvelaRoute({
  permission: 'huvela.time.treat',
  input: treatmentInputSchemas.requestTreatmentInput,
  operation: requestTreatment,
  status: 201,
});
