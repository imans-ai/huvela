import { moderationQueue, recognitionInputs } from '../../../../areas/recognition';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recognition/moderation — reported Recognitions with their due instants, and those hidden lately. */
export default defineHuvelaRoute({
  permission: 'huvela.recognition.moderate',
  input: recognitionInputs.emptyQuery,
  operation: moderationQueue,
});
