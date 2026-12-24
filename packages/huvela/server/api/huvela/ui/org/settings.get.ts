import { defineHuvelaRoute } from '../../../../kernel/http';
import { orgSettings, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/settings — the Organization's design settings. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.nothing,
  operation: orgSettings,
});
