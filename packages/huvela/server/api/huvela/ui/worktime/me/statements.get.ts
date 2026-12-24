import { closingInputs, myStatements } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/me/statements — my sheets and issued statements. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: closingInputs.myStatementsInput,
  operation: myStatements,
});
