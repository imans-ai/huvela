import { defineHuvelaRoute } from '../../../../kernel/http';
import { meetingsInputs, cadenceHealth } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/cadence-health — dates and cadence health of the team's or the covered people's series. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.scopeInput,
  operation: cadenceHealth,
});
