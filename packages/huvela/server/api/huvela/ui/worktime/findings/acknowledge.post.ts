import { defineHuvelaRoute } from '../../../../../kernel/http';
import { acknowledgeFindings, resultsInputs } from '../../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/findings/acknowledge — a time specialist acknowledges findings in their population. */
export default defineHuvelaRoute({
  permission: 'huvela.time.treat',
  input: resultsInputs.timeAcknowledgeInput,
  operation: acknowledgeFindings,
});
