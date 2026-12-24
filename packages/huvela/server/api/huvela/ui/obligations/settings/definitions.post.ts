import { definitionsInputs, saveDefinition } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/settings/definitions — creates an Organization-defined obligation. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.configure',
  input: definitionsInputs.definitionInput,
  operation: saveDefinition,
  status: 201,
});
