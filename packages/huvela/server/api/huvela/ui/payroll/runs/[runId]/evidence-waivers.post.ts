import { payrollStatementsInputs, waiveEvidence } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/evidence-waivers — waives publication or payment evidence with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollStatementsInputs.evidenceWaiver,
  operation: waiveEvidence,
});
