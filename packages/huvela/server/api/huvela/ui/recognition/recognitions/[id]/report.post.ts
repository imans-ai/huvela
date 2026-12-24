import { recognitionInputs, report } from '../../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions/[id]/report — reports it to the moderators. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.use',
  input: recognitionInputs.reportInput,
  operation: report,
});
