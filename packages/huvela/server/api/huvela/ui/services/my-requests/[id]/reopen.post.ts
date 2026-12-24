import { reopen, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: requestsInputs.reopenInput, operation: reopen });
