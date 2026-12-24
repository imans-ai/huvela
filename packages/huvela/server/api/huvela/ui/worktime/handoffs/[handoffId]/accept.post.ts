import { acceptHandoff, handoffInputs } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/handoffs/[handoffId]/accept — payroll records that it took the revision. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.acceptInput,
  operation: acceptHandoff,
});
