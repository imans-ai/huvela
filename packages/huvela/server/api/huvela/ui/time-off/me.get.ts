import { myTimeOff, requestsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/me — the viewer's own time off: balances per lot, the types they may ask for, absences and requests. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.empty,
  operation: myTimeOff,
});
