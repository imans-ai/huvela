import { governanceInputs, searchHolds } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/holds — the Legal Holds. */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.view',
  input: governanceInputs.holdsQuery,
  operation: searchHolds,
});
