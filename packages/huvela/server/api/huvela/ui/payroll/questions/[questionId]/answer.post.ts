import { answerStatementQuestion, payrollStatementsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/questions/[questionId]/answer — answers a Statement Question (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollStatementsInputs.answerInput,
  operation: answerStatementQuestion,
});
