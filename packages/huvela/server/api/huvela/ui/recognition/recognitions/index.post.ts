import { recognise, recognitionInputs } from '../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions — gives a Recognition (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.recogniseInput,
  operation: recognise,
  status: 201,
});
