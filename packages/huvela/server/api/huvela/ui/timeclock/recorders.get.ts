import { journalInputs, recorders } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorders — every Recorder with its classification label and chain head. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: journalInputs.nothing,
  operation: recorders,
});
