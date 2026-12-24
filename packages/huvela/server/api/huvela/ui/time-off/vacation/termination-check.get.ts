import { vacationTerminationCheck, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/termination-check — the programmed vacation a termination would cut. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.terminationCheckInput,
  operation: vacationTerminationCheck,
});
