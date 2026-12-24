import { candidaciesInputs, myCandidacies } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies/mine — the viewer's own Candidacies with a simplified status. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: candidaciesInputs.nothing,
  operation: myCandidacies,
});
