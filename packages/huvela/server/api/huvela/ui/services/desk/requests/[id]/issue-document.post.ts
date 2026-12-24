import { issueDocument, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: requestsInputs.issueDocumentInput, operation: issueDocument });
