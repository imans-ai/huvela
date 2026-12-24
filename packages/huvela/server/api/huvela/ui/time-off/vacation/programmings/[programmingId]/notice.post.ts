import { issueVacationNotice, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/programmings/[programmingId]/notice — issues the vacation notice (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: programmingInputs.issueNoticeInput,
  operation: issueVacationNotice,
});
