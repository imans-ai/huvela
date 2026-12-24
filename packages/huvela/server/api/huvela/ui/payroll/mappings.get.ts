import { inputMappings, payrollInputsInputs } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/payroll/mappings — the Input Mapping of a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.configure',
  input: payrollInputsInputs.mappingQuery,
  operation: inputMappings,
});
