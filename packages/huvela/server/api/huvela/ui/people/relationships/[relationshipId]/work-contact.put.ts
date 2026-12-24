import { changeWorkContact, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PUT /api/huvela/ui/people/relationships/[relationshipId]/work-contact — changes the work e-mail and phone (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.workContactInput,
  operation: changeWorkContact,
});
