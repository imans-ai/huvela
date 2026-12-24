import { closingInputs, reopenGoal } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.reopen', input: closingInputs.reopen, operation: reopenGoal });
