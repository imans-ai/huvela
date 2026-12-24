import { assessmentFor, closingInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: closingInputs.goalInput, operation: assessmentFor });
