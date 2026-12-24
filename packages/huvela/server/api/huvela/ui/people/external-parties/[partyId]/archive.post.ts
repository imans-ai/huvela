import { archiveExternalParty, relationshipsExternalInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/external-parties/[partyId]/archive — archives or restores an External Party (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.archivePartyInput,
  operation: archiveExternalParty,
});
