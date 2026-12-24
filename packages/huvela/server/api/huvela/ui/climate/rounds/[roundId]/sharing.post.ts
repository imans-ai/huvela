import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { advanceSharing, resultsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/[roundId]/sharing — advances a Round's results to a later sharing stage (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: resultsInputs.advanceSharing,
  operation: advanceSharing,
});
