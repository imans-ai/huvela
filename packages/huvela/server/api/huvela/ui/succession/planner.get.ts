import { plannerScreen, plannerScreenInput } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.read', input: plannerScreenInput, operation: plannerScreen });
