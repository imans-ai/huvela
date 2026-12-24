import { recognitionInputs, saveSettings } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PATCH /api/huvela/ui/recognition/settings — saves the settings (send If-Match, "0" the first time). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.configure',
  input: recognitionInputs.settingsInput,
  operation: saveSettings,
});
