import { payrollStatementsInputs, statementQuestions } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/payroll/questions — Statement Questions of the people the viewer reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollStatementsInputs.questionList,
  operation: statementQuestions,
});
