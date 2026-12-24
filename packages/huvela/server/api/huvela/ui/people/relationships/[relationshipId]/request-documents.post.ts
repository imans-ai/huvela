import { requestMissingDocuments, requirementsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/request-documents — asks the person for every document the relationship still needs, each with a Task. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: requirementsInputs.relationshipRef,
  operation: requestMissingDocuments,
});
