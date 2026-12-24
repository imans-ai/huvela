import { resultSettingsInput, saveWorktimeResultSettings } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.time.configure', input: resultSettingsInput, operation: saveWorktimeResultSettings });
