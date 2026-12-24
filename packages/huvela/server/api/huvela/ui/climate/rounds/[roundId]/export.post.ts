import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { exportResults, resultsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/[roundId]/export — a CSV of the Round's results within what the holder may read. */
export default defineHuvelaRoute({
  permission: 'huvela.climate_results.export',
  input: resultsInputs.roundId,
  operation: exportResults,
});
