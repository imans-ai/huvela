import { candidaciesInputs, personHistory } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/people/[personId]/history — the Person's Candidacies a recruiter reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.byPerson,
  operation: personHistory,
});
