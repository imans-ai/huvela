import { opportunityHost, opportunitySaveInput, saveOpportunity } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: opportunityHost, input: opportunitySaveInput, operation: saveOpportunity });
