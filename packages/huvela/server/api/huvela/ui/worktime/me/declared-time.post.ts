import { declareTime, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/me/declared-time — I declare time I worked without punches (a trip, external work); it goes to my manager. */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.declareTimeInput,
  operation: declareTime,
  status: 201,
});
