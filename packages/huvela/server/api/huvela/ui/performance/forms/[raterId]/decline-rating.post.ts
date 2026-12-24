import { declineRating, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.participate', input: reviewsInputs.declineRatingInput, operation: declineRating });
