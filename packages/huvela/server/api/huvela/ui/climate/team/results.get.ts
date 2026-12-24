import { defineHuvelaRoute } from '../../../../../kernel/http';
import { resultsInputs, teamResults } from '../../../../../areas/climate';

/** GET /api/huvela/ui/climate/team/results — the results of the groups the viewer heads today, in the Rounds shared with managers. */
export default defineHuvelaRoute({
  permission: 'huvela.climate_results.team',
  input: resultsInputs.empty,
  operation: teamResults,
});
