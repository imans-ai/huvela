import { closingInputs, contestStatement } from '../../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/me/statements/[sheetId]/contest — I contest my statement or one of its days. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: closingInputs.contestStatementInput,
  operation: contestStatement,
  status: 201,
});
