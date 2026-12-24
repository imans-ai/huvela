import { closeStatementQuestion, payrollStatementsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/questions/[questionId]/close — closes a Statement Question for payroll (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollStatementsInputs.questionRef,
  operation: closeStatementQuestion,
});
