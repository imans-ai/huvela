import { goalSettingsInput, saveGoalSettings } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.configure', input: goalSettingsInput, operation: saveGoalSettings });
