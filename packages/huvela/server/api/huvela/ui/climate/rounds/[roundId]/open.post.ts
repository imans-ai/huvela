import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { openRound, roundsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/[roundId]/open — opens a scheduled Round now (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.roundId,
  operation: openRound,
});
