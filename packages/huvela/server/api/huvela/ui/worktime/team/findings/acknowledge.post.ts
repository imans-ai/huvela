import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { acknowledgeFindings, resultsInputs } from '../../../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/team/findings/acknowledge — the manager acknowledges findings of a current report ("no absence" included). */
export default defineHuvelaRoute({
  permission: 'huvela.time.acknowledge',
  input: resultsInputs.teamAcknowledgeInput,
  operation: acknowledgeFindings,
});
