import { leavesInputs, myLeaves } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/me/leaves — the person's own sickness and parental absences, certificates and protections. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: leavesInputs.nothing,
  operation: myLeaves,
});
