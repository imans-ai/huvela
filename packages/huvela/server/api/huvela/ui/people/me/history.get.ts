import { historyInputs, myHistory } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/history — the viewer's own career history. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: historyInputs.noInput,
  operation: myHistory,
});
