import { candidaciesInputs, addCandidacy } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies — adds a candidate to an Opening. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.addInput,
  operation: addCandidacy,
});
