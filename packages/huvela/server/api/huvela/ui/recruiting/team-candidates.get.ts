import { openingsInputs, teamCandidates } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/team-candidates — Persons whose names match, for the team pickers. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.searchQuery,
  operation: teamCandidates,
});
