import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, sharedResult } from '../../../../../areas/assessments';

/** GET /api/huvela/ui/assessments/shared/[shareId] — a result shared with the viewer; the view is recorded and shown to its Person. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.shareQuery,
  operation: sharedResult,
});
