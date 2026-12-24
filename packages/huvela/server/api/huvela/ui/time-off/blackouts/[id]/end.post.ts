import { blackoutsInputs, endBlackoutPeriod } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/blackouts/[id]/end — ends a Blackout Period: it no longer applies (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: blackoutsInputs.blackoutRef,
  operation: endBlackoutPeriod,
});
