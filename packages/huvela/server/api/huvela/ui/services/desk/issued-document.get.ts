import { lookupIssuedDocument, requestsInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: requestsInputs.lookupIssuedDocumentInput, operation: lookupIssuedDocument });
