import { answerContest, treatmentInputSchemas } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/contests/[contestId]/answer — a time specialist who did not author what is contested answers it (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.time.treat',
  input: treatmentInputSchemas.answerContestInput,
  operation: answerContest,
});
