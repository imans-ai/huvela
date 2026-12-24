import { archiveNamedAudience, audienceInputs } from '../../../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/audience/named/[id]/archive — archives a Named Audience (send `If-Match`); stored versions stay. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.archiveNamedInput,
  operation: archiveNamedAudience,
});
