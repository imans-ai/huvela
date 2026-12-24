import { draftRelationship, relationshipsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships — drafts a relationship and its hire Movement; returns the findings and the pack's review. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.draftInput,
  operation: draftRelationship,
  status: 201,
});
