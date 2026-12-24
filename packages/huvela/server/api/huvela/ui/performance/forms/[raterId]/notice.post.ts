import { acknowledgeNotice, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.participate', input: reviewsInputs.raterRef, operation: acknowledgeNotice });
