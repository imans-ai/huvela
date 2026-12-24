import { contestResult, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.participate', input: reviewsInputs.contestInput, operation: contestResult });
