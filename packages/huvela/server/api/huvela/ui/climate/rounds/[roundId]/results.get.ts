import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { resultsInputs, roundResults } from '../../../../../../areas/climate';

/** GET /api/huvela/ui/climate/rounds/[roundId]/results — one view of a Round's results, as far as the viewer may read them. */
export default defineHuvelaRoute({
  permission: 'huvela.climate_results.read',
  input: resultsInputs.roundResults,
  operation: roundResults,
});
