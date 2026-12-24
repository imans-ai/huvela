import { managementInputs, teamSummary } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/team-summary — the counts other areas contribute to "My team", over the team as of today. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: managementInputs.emptyQuery,
  operation: teamSummary,
});
