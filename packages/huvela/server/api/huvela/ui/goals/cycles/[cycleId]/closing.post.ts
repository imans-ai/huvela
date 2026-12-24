import { closeCycle, closingInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.manage', input: closingInputs.cycleInput, operation: closeCycle });
