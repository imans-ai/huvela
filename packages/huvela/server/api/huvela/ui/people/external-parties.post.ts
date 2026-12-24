import { createExternalParty, relationshipsExternalInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/external-parties — saves a new External Party (agency, provider, contractor company, school, training entity). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.createPartyInput,
  operation: createExternalParty,
  status: 201,
});
