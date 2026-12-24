import { reorganizationDetail, reorganizationsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/reorganizations/[reorganizationId] — a plan with its preview: the chart before and after, people left, manager changes, the access diff. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.planRef,
  operation: reorganizationDetail,
});
