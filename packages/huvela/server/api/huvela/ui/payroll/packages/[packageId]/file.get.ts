import { packageFile, payrollHandoffInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/packages/[packageId]/file — the rendered package, for a reader who reaches everyone it lists (logged). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollHandoffInputs.packageRef,
  operation: packageFile,
});
