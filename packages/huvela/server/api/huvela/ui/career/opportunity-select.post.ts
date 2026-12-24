import { opportunityHost, select, selectInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: opportunityHost, input: selectInput, operation: select });
