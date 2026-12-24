import { saveInitiative, saveInitiativeInput } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: saveInitiativeInput, operation: saveInitiative });
