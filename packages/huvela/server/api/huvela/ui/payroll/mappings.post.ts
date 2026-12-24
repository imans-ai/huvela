import { payrollInputsInputs, saveInputMapping } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/payroll/mappings — sets or clears the element of a fact type. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.configure',
  input: payrollInputsInputs.mappingInput,
  operation: saveInputMapping,
});
