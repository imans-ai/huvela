import { mine, recognitionInputs } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recognition/mine — what the viewer gave and received, their questions and preferences. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.emptyQuery,
  operation: mine,
});
