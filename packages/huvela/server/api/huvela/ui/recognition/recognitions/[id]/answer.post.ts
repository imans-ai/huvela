import { answerPublication, recognitionInputs } from '../../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions/[id]/answer — a recipient answers the publication question (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.answerInput,
  operation: answerPublication,
});
