import { requestsInputs, setPriority } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: requestsInputs.priorityInput, operation: setPriority });
