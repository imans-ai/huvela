import { acknowledgeGoal, planInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: planInputs.acknowledgeGoalInput, operation: acknowledgeGoal });
