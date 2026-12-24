import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, capabilityCatalogue } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/catalogue — every capability the profile editor offers, with the presets. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.none,
  operation: capabilityCatalogue,
});
