import { chainsInputs, transferPreview } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/[relationshipId]/transfer-preview — what a transfer to another Legal Entity would pre-fill there. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.manage',
  input: chainsInputs.transferPreviewQuery,
  operation: transferPreview,
});
