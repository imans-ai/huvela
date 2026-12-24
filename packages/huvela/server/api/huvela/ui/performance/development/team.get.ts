import { defineHuvelaRoute } from '../../../../../kernel/http';
import { developmentInputs, teamPlans } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/development/team — the Development Plans of the viewer's direct reports. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.nothing,
  operation: teamPlans,
});
