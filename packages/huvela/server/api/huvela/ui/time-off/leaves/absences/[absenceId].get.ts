import { leaveDetail, leavesInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/leaves/absences/[absenceId] — the leave panel of one absence (certificates, cases, parental facts, protections), as the viewer may see it; the person reads their own. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: leavesInputs.absenceRef,
  operation: leaveDetail,
});
