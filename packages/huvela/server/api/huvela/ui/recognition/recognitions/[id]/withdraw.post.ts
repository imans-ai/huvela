import { recognitionInputs, withdraw } from '../../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions/[id]/withdraw — the author withdraws it (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.idInput,
  operation: withdraw,
});
