import { exportHandoff, handoffInputs } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/handoffs/[handoffId]/export — the CSV for an external payroll (logged; not a statutory file). */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.handoffRef,
  operation: exportHandoff,
});
