import { treatmentInputSchemas, withdrawDeclaredTime } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/declared-time/[declaredTimeId]/withdraw — the requester withdraws a Declared Time that waits (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.time.request',
  input: treatmentInputSchemas.declaredRef,
  operation: withdrawDeclaredTime,
});
