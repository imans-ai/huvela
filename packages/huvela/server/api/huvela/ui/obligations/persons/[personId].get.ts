import { obligationsInputs, obligationsFor } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/persons/[personId] — a Person's obligations, live and closed. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: obligationsInputs.personRef,
  operation: obligationsFor,
});
