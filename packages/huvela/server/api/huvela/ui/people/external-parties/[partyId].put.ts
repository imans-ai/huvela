import { changeExternalParty, relationshipsExternalInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/people/external-parties/[partyId] — changes an External Party (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.changePartyInput,
  operation: changeExternalParty,
});
