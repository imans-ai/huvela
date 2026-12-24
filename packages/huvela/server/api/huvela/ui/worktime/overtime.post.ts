import { defineHuvelaRoute } from '../../../../kernel/http';
import { requestOvertime, resultsInputs } from '../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/overtime — the worker or their manager asks for an Overtime Authorisation. */
export default defineHuvelaRoute({
  permission: 'huvela.overtime.request',
  input: resultsInputs.overtimeInput,
  operation: requestOvertime,
  status: 201,
});
