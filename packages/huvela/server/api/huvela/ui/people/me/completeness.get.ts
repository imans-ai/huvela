import { completenessInputs, completenessOf } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/completeness — what is missing in the viewer's own record for a purpose (default `confirmation`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: completenessInputs.myQuery,
  operation: completenessOf,
});
