import { defineHuvelaRoute } from '../../../../kernel/http';
import { templatesInputs, publishRatingScale } from '../../../../areas/performance';

/** POST /api/huvela/ui/performance/rating-scales — publishes the next version of a Rating Scale family. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.ratingScaleInput,
  operation: publishRatingScale,
  status: 201,
});
