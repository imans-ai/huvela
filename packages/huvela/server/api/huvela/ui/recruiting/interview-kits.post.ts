import { evaluationInputs, saveInterviewKit } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/interview-kits — creates or changes an Interview Kit. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: evaluationInputs.kitInput,
  operation: saveInterviewKit,
});
