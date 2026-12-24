import { audienceInputs, previewAudience } from '../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/audience/preview — how many people a definition or a stored version addresses, one breakdown and the names inside the author's cover. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.previewInput,
  operation: previewAudience,
});
