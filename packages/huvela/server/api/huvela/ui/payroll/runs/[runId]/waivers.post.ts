import { payrollFindingsInputs, waiveFinding } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/waivers — waives a waivable finding, with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.waive',
  input: payrollFindingsInputs.waiverInput,
  operation: waiveFinding,
  status: 201,
});
