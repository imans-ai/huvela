import { lateInputs, payrollLateInputSchemas } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.payroll.view', input: payrollLateInputSchemas.lateQuery, operation: lateInputs });
