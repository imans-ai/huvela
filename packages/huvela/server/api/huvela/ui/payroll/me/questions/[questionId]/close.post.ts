import { closeStatementQuestion, payrollStatementsInputs } from '../../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/me/questions/[questionId]/close — closes one of my questions (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.ask',
  input: payrollStatementsInputs.questionRef,
  operation: closeStatementQuestion,
});
