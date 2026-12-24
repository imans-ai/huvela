import { classifyGap, handoffsInputs } from '../../../../../areas/time-off';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/gaps/classify — classifies one attendance gap. */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: handoffsInputs.classifyInput,
  operation: classifyGap,
});
