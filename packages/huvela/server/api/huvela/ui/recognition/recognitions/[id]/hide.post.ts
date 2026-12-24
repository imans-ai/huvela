import { hideMine, recognitionInputs } from '../../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions/[id]/hide — a recipient removes it (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.idInput,
  operation: hideMine,
});
