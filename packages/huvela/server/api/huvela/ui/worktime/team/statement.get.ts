import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reportStatement, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/team/statement — a current report's provisional Time Statement of a calendar month. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: resultsInputs.reportStatementQuery,
  operation: reportStatement,
});
