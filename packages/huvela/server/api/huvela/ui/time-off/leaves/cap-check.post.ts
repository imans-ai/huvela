import { leavesInputs, windowCapCheck } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/cap-check — checks an absence against its type's statutory cap before saving. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: leavesInputs.capCheckInput,
  operation: windowCapCheck,
});
