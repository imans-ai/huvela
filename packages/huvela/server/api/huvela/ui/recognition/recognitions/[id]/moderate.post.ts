import { moderate, recognitionInputs } from '../../../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recognition/recognitions/[id]/moderate — a moderator hides it with a reason, or keeps it. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.moderate',
  input: recognitionInputs.moderateInput,
  operation: moderate,
});
