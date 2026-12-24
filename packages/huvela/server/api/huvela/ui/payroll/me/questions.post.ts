import { askStatementQuestion, payrollStatementsInputs } from '../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/me/questions — asks a question about one of my statements. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.ask',
  input: payrollStatementsInputs.questionInput,
  operation: askStatementQuestion,
  status: 201,
});
