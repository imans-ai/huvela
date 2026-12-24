import { resultDocument, reviewsInputs } from '../../../../../../areas/performance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: reviewsInputs.resultDocumentInput, operation: resultDocument });
