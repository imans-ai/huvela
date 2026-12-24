import { acknowledgeStatement, closingInputs } from '../../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/me/statements/[sheetId]/acknowledge — I acknowledge my statement (seeing is not agreeing). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: closingInputs.acknowledgeStatementInput,
  operation: acknowledgeStatement,
});
