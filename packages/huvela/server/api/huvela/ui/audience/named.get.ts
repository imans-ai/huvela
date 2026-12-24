import { audienceInputs, namedAudiences } from '../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/audience/named — the Named Audiences, by name. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.namedQuery,
  operation: namedAudiences,
});
