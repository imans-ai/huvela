import { configurationInputs, saveSettings } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/settings — changes the recruiting settings. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: configurationInputs.settingsInput,
  operation: saveSettings,
});
