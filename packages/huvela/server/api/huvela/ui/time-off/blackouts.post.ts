import { blackoutsInputs, saveBlackoutPeriod } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/blackouts — creates or changes a Blackout Period (send `If-Match` on a change). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: blackoutsInputs.saveInput,
  operation: saveBlackoutPeriod,
});
