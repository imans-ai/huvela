import { defineHuvelaRoute } from '../../../../../kernel/http';
import { roundsInputs, scheduleRound } from '../../../../../areas/climate';

/** PATCH /api/huvela/ui/climate/rounds/[roundId] — changes a scheduled Round (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.scheduleRound,
  operation: scheduleRound,
});
