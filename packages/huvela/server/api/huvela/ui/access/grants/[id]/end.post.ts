import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, endGrant } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/grants/[id]/end — ends a Grant now (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.endInput,
  operation: endGrant,
});
