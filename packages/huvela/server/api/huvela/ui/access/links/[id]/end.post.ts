import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, unlinkPerson } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/links/[id]/end — ends a link (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.endInput,
  operation: unlinkPerson,
});
