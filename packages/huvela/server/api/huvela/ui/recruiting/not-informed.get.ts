import { candidaciesInputs, notInformed } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/not-informed — rejected Candidacies nobody informed. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: candidaciesInputs.notInformedQuery,
  operation: notInformed,
});
