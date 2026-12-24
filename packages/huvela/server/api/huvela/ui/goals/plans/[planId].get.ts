import { planForApproval, planInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: planInputs.planIdInput, operation: planForApproval });
