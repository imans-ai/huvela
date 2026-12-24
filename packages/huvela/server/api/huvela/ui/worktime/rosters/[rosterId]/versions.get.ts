import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { rosterVersions, rostersInputs } from '../../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/rosters/[rosterId]/versions — the roster's published versions, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.plan',
  input: rostersInputs.rosterQuery,
  operation: rosterVersions,
});
