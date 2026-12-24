import { governanceInputs, searchConsents } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/consents — the consents the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.consentQuery,
  operation: searchConsents,
});
