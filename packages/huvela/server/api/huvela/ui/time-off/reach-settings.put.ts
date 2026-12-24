import { reachSettingsInput, saveTimeOffReachSettings } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.time_off.configure', input: reachSettingsInput, operation: saveTimeOffReachSettings });
