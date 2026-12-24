import { openClassificationReview, relationshipsExternalInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/classification-reviews — opens a Classification Review. */
export default defineHuvelaRoute({
  permission: 'huvela.classification_review.manage',
  input: relationshipsExternalInputs.openReviewInput,
  operation: openClassificationReview,
  status: 201,
});
