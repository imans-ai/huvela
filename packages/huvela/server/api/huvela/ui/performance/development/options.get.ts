import { defineHuvelaRoute } from '../../../../../kernel/http';
import { developmentInputs, developmentOptions } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/development/options — the action kinds and objective reference kinds a plan may use. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.nothing,
  operation: developmentOptions,
});
