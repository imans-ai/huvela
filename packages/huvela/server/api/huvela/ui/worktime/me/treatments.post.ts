import { requestTreatment, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/me/treatments — I ask to fix one of my days (include, disregard, pair, justify); it goes to my manager. */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.requestTreatmentInput,
  operation: requestTreatment,
  status: 201,
});
