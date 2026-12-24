import { candidaciesInputs, toReview } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/candidacies/to-review — the hiring manager's Candidacies waiting for review. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.nothing,
  operation: toReview,
});
