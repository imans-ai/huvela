import { bulk, candidaciesInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/candidacies/bulk — one action over many Candidacies, each reported; `preview` writes nothing. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.bulkInput,
  operation: bulk,
});
