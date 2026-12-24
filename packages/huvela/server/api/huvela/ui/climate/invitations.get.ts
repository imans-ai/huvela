import { defineHuvelaRoute } from '../../../../kernel/http';
import { myInvitations, roundsInputs } from '../../../../areas/climate';

/** GET /api/huvela/ui/climate/invitations — the viewer's open survey invitations. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: roundsInputs.empty,
  operation: myInvitations,
});
