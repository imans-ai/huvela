import { definitionsInputs, listDefinitions } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/obligations/settings/definitions — the pack's and the Organization's definitions of a Legal Entity on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.view',
  input: definitionsInputs.definitionsQuery,
  operation: listDefinitions,
});
