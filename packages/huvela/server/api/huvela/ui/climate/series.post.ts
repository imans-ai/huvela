import { defineHuvelaRoute } from '../../../../kernel/http';
import { roundsInputs, saveSeries } from '../../../../areas/climate';

/** POST /api/huvela/ui/climate/series — creates a pulse Series, or changes one and makes it active (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: roundsInputs.saveSeries,
  operation: saveSeries,
});
