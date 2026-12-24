import { recognitionInputs, setPreference } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PATCH /api/huvela/ui/recognition/preference — the viewer's own preferences (send If-Match, "0" the first time). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.preferenceInput,
  operation: setPreference,
});
