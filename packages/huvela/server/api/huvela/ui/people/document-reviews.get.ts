import { requirementsInputs, reviewQueue } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/document-reviews — the uploads waiting for review that the viewer may decide, oldest first. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: requirementsInputs.emptyInput,
  operation: reviewQueue,
});
