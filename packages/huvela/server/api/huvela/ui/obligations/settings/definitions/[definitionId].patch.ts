import { definitionsInputs, saveDefinition } from '../../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PATCH /api/huvela/ui/obligations/settings/definitions/[definitionId] — changes an Organization-defined obligation (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.configure',
  input: definitionsInputs.definitionChange,
  operation: saveDefinition,
});
