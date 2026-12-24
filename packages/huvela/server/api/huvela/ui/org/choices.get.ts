import { defineHuvelaRoute } from '../../../../kernel/http';
import { orgChoices, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/choices — the open units, offered Jobs and active Cost Centres on a date, for pickers on any screen. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: orgStructureInputs.unitTreeQuery,
  operation: orgChoices,
});
