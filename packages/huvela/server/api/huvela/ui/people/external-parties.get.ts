import { listExternalParties, relationshipsExternalInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/external-parties — the Organization's External Parties, by name, optionally by role or words. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.listPartiesQuery,
  operation: listExternalParties,
});
