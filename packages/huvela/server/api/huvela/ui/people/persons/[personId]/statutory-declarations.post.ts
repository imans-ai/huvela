import { recordStatutoryDeclaration, protectedInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/statutory-declarations — records a Statutory Declaration field for a Legal Entity (send `If-Match` when one is current). */
export default defineHuvelaRoute({
  permission: 'huvela.protected.manage',
  input: protectedInputs.recordStatutoryDeclarationInput,
  operation: recordStatutoryDeclaration,
});
