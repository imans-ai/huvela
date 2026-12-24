import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { resultsInputs, seriesTrend } from '../../../../../../areas/climate';

/** GET /api/huvela/ui/climate/series/[seriesId]/trend — a Series' released Rounds, a line per cell the viewer may read. */
export default defineHuvelaRoute({
  permission: 'huvela.climate_results.read',
  input: resultsInputs.seriesId,
  operation: seriesTrend,
});
