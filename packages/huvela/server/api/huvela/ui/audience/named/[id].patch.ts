import { audienceInputs, saveNamedAudience } from '../../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/audience/named/[id] — renames a Named Audience or saves its next version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.updateNamedInput,
  operation: saveNamedAudience,
});
