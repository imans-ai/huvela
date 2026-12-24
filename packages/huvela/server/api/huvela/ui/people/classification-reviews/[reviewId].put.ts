import { recordClassificationReview, relationshipsExternalInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/people/classification-reviews/[reviewId] — records the answers of an open review and, with `conclude`, its conclusion (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.classification_review.manage',
  input: relationshipsExternalInputs.recordReviewInput,
  operation: recordClassificationReview,
});
