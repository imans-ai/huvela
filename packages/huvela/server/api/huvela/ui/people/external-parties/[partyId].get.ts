import { getExternalParty, relationshipsExternalInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/external-parties/[partyId] — one External Party. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.partyRef,
  operation: getExternalParty,
});
