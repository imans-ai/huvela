import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, revokeShare } from '../../../../../areas/assessments';

/** DELETE /api/huvela/ui/assessments/shares/[shareId] — revokes one of the viewer's shares (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.use',
  input: assessmentsInputs.shareQuery,
  operation: revokeShare,
});
