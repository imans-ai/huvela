import { disposeDependant, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/dependants/[id]/dispose — disposes of a Dependant proposed for disposal, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.disposeDependantInput,
  operation: disposeDependant,
});
