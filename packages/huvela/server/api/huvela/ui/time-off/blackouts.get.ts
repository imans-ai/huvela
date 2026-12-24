import { blackoutPeriods, blackoutsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/blackouts — the Blackout Periods, in date order. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: blackoutsInputs.listQuery,
  operation: blackoutPeriods,
});
