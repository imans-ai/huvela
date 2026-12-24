import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cancelRound, roundsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/[roundId]/cancel — cancels a Round before it opens (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.roundId,
  operation: cancelRound,
});
