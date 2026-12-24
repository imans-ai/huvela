import { INSIGHTS_CONFIGURE, saveSettings, settingsInput } from '../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: INSIGHTS_CONFIGURE, input: settingsInput, operation: saveSettings });
