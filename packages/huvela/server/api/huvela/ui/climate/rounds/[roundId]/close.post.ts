import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { closeRound, roundsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/[roundId]/close — closes a Round at or after its closing time (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.roundId,
  operation: closeRound,
});
