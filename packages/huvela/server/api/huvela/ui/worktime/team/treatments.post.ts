import { requestTreatment, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/team/treatments — a manager asks to fix a current report's day; it goes to a time specialist. */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.requestTreatmentInput,
  operation: requestTreatment,
  status: 201,
});
