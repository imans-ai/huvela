import { defineHuvelaRoute } from '../../../../kernel/http';
import { programmes, templatesInputs } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/programmes — every Review Programme with the reviews it enrolled. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.nothing,
  operation: programmes,
});
