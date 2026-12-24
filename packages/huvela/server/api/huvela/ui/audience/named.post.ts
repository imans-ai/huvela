import { audienceInputs, saveNamedAudience } from '../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/audience/named — saves a new Named Audience from a name and a definition. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.createNamedInput,
  operation: saveNamedAudience,
  status: 201,
});
