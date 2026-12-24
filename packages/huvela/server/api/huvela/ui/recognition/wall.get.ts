import { recognitionInputs, wall } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recognition/wall — the public Recognitions, newest first, with filters and a cursor. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.wallQuery,
  operation: wall,
});
