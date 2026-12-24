import { leavesInputs, reportableLeaves } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/reportable-leaves — the reportable stretches of a Legal Entity's absences in a range, with motive codes and fingerprints, for the obligations area. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.export',
  input: leavesInputs.reportableQuery,
  operation: reportableLeaves,
});
