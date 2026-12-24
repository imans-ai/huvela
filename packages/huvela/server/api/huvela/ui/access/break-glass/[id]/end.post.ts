import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, endGrant } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/break-glass/[id]/end — closes one's own break-glass early (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.access.break_glass',
  input: accessInputs.endInput,
  operation: endGrant,
});
