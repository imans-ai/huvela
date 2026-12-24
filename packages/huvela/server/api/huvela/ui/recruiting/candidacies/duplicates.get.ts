import { candidaciesInputs, candidateDuplicates } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies/duplicates — the duplicate proposals for a candidate about to be added. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.duplicatesQuery,
  operation: candidateDuplicates,
});
