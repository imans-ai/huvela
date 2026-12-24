import { commentInputs, reviewComment } from '../../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate_comments.review', input: commentInputs.review, operation: reviewComment });
