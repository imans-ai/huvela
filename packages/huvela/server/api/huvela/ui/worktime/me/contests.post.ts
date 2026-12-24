import { contest, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/me/contests — I contest a treatment of my time or one of my days; HR answers in writing. */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.contestInput,
  operation: contest,
  status: 201,
});
