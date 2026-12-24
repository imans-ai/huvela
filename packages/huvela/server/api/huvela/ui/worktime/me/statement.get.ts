import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myStatement, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/statement — the worker's provisional Time Statement of a calendar month. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.myStatementQuery,
  operation: myStatement,
});
