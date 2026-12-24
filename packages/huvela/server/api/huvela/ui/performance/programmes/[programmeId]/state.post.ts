import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { setProgrammeState, templatesInputs } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/programmes/[programmeId]/state — activates, pauses or retires a Review Programme (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.programmeStateInput,
  operation: setProgrammeState,
});
