import { chainsInputs, draftSuccessor } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/successors — drafts a relationship that follows a predecessor (rehire, group transfer, succession, conversion); returns the findings and the chain verdict. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: chainsInputs.successorInput,
  operation: draftSuccessor,
  status: 201,
});
