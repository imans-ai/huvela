import { opportunityHost, opportunityPublishInput, publishOpportunity } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: opportunityHost, input: opportunityPublishInput, operation: publishOpportunity });
