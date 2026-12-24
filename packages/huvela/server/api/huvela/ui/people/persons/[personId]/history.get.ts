import { historyInputs, personHistory } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/history — the Person's career history as HR sees it (`includeAll`: Corrections and cancelled Movements too). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: historyInputs.personHistoryQuery,
  operation: personHistory,
});
