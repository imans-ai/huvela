import { requirementsInputs, reviewDocument } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/document-reviews/[documentId] — accepts or rejects an upload with a reason (send the Document's `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: requirementsInputs.reviewInput,
  operation: reviewDocument,
});
