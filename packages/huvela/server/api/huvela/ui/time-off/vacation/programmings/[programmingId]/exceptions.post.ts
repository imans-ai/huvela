import { recordProgrammingException, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/programmings/[programmingId]/exceptions — records the decision on exceptions (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.override',
  input: programmingInputs.recordExceptionInput,
  operation: recordProgrammingException,
});
