import { closingInputs, submitSelfAssessment } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: closingInputs.submitSelf, operation: submitSelfAssessment });
