import { managementInputs, teamMember } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/team/[relationshipId] — the employment basics of one report the viewer may read today. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: managementInputs.teamMemberQuery,
  operation: teamMember,
});
