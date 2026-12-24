import { changeTeam, openingsInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings/[id]/team — sets the hiring team. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.teamInput,
  operation: changeTeam,
});
