import { closingInputs, submitReview } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: closingInputs.submitReview, operation: submitReview });
