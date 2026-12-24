import { journalInputs, verifyJournal } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorders/[recorderId]/verify — checks the Recorder's own hash chain. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: journalInputs.verifyInput,
  operation: verifyJournal,
});
