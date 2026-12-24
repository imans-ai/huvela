import { completenessInputs, teamCompleteness } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/team/completeness — for each report of the viewer, how many completeness findings block and warn (counts only). */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: completenessInputs.teamQuery,
  operation: teamCompleteness,
});
