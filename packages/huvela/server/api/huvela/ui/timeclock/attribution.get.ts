import { attributionInbox, fileInputs } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/attribution — imported marks no relationship matched, one entry per Recorder and worker identifier. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.inboxInput,
  operation: attributionInbox,
});
