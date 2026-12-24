import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { pauseSeries, roundsInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/series/[seriesId]/pause — pauses a Series (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.seriesId,
  operation: pauseSeries,
});
