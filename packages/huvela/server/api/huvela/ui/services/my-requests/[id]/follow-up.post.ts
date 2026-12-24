import { followUp, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: requestsInputs.followUpInput, operation: followUp, status: 201 });
