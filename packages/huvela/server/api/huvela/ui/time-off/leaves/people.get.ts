import { leavePeople, leavesInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/leaves/people — people matching a name, for HR's leave forms. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.peopleQuery,
  operation: leavePeople,
});
