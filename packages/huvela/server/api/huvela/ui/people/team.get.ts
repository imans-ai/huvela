import { managementInputs, myTeam } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/team — "My team" as of today: reports, who is coming and leaving, acting periods. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: managementInputs.emptyQuery,
  operation: myTeam,
});
