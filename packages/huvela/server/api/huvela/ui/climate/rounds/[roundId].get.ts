import { defineHuvelaRoute } from '../../../../../kernel/http';
import { roundProgress, roundsInputs } from '../../../../../areas/climate';

/** GET /api/huvela/ui/climate/rounds/[roundId] — a Round's settings and progress. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: roundsInputs.roundId,
  operation: roundProgress,
});
