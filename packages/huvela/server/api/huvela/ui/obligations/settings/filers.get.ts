import { definitionsInputs, filers } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/settings/filers — who files each Filing Family at a Legal Entity on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: definitionsInputs.filersQuery,
  operation: filers,
});
