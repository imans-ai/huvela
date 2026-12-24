import { chainOf, chainsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/chain — the Person's relationships the viewer may see as a chain: predecessors, successors, recognised service, ends and the actions that apply. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: chainsInputs.chainQuery,
  operation: chainOf,
});
