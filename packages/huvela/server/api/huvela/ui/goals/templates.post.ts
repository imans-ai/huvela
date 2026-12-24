import { planInputs, saveTemplate } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.configure', input: planInputs.templateInput, operation: saveTemplate });
