import { recognitionInputs, settings } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recognition/settings — the settings, the Organization's totals and the countries' notes. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.configure',
  input: recognitionInputs.emptyQuery,
  operation: settings,
});
