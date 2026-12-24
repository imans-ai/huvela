import { lifecycleInputs, mergePreview } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/merge-preview — what merging one Person into another would compare and move, and why it would be refused. */
export default defineHuvelaRoute({
  permission: 'huvela.people.merge',
  input: lifecycleInputs.mergePreviewQuery,
  operation: mergePreview,
});
