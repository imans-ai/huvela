import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, makeAvailable } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/instruments/[id]/available — offers the latest version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.instrumentId,
  operation: makeAvailable,
});
