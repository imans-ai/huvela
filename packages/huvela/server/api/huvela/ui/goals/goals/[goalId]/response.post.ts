import { closingInputs, respondToAssessment } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: closingInputs.respond, operation: respondToAssessment });
