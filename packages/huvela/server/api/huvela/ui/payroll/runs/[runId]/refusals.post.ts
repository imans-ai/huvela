import { payrollHandoffInputs, recordRefusal } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/refusals — records the processor's refusal; the run opens its next revision. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollHandoffInputs.refusalInput,
  operation: recordRefusal,
  status: 201,
});
