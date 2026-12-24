import { rate, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: requestsInputs.rateInput, operation: rate });
