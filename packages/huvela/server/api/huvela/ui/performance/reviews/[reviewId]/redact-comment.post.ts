import { redactComment, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.moderate', input: reviewsInputs.redactInput, operation: redactComment });
