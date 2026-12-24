import { journal, journalInputs } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorders/[recorderId]/journal — a Recorder's records over a range of local dates, those of people outside the reader's population left out and counted. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: journalInputs.journalInput,
  operation: journal,
});
