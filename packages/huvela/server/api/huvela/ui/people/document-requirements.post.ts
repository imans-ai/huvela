import { requirementsInputs, saveDocumentRequirement } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/document-requirements — saves the Organization's own requirement, or holds a pack one outside Huvela (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: requirementsInputs.saveRequirementInput,
  operation: saveDocumentRequirement,
});
