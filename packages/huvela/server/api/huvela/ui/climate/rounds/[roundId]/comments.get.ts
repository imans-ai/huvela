import { commentInputs, commentsToReview } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate_comments.review', input: commentInputs.round, operation: commentsToReview });
