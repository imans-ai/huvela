import { classificationReviewsOf, relationshipsExternalInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/[relationshipId]/classification-reviews — the confidential Classification Reviews of a contractor or an external worker. */
export default defineHuvelaRoute({
  permission: 'huvela.classification_review.manage',
  input: relationshipsExternalInputs.relationshipRef,
  operation: classificationReviewsOf,
});
