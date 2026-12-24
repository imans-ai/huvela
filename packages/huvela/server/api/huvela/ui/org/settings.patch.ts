import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveOrgSettings, orgStructureInputs } from '../../../../areas/org';

/** PATCH /api/huvela/ui/org/settings — changes the default reporting mode of new relationships (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.settingsChange,
  operation: saveOrgSettings,
});
