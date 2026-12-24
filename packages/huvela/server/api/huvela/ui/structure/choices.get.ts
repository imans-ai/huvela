import { defineHuvelaRoute } from '../../../../kernel/http';
import { structureChoices, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/choices — the Legal Entities, Establishments and Work Locations in use, for pickers on any screen. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: structureInputs.nothing,
  operation: structureChoices,
});
