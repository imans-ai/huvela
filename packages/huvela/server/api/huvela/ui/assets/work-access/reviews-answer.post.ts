import { answerReview, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/reviews-answer — answers an Access Review. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.review',
  input: workAccessInputs.reviewInput,
  operation: answerReview,
});
