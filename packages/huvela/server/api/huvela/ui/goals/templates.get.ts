import { cycleInputs, listTemplates } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.configure', input: cycleInputs.emptyQuery, operation: listTemplates });
