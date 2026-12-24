import { celebrations, recognitionInputs } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recognition/celebrations — the Celebrations of the viewer's audience in a window. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.celebrationsQuery,
  operation: celebrations,
});
