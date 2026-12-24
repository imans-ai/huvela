import { audienceInputs, describeAudience } from '../../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/audience/versions/[id] — one version's criteria and Persons, named only inside the author's cover. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.versionQuery,
  operation: describeAudience,
});
