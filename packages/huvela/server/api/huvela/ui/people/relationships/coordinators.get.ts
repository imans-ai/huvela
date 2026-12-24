import { coordinatorChoices, relationshipsExternalInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/coordinators — relationships of a Legal Entity that may be a Contract Coordinator. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsExternalInputs.coordinatorChoicesQuery,
  operation: coordinatorChoices,
});
