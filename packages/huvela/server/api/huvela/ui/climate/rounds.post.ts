import { defineHuvelaRoute } from '../../../../kernel/http';
import { roundsInputs, scheduleRound } from '../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds — schedules a Round. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.scheduleRound,
  operation: scheduleRound,
  status: 201,
});
