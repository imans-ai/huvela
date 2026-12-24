import { journalInputs, recordPunch } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/timeclock/me/punches — the signed-in worker punches (browser or phone); send `Idempotency-Key`, the same as the body's key. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.punch',
  input: journalInputs.punchInput,
  operation: recordPunch,
  status: 201,
});
