import { defineHuvelaRoute } from '../../../../kernel/http';
import { templatesInputs, ratingScales } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/rating-scales — every Rating Scale version. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.nothing,
  operation: ratingScales,
});
