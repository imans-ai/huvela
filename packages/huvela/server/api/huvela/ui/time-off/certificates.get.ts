import { certificateQueue, leavesInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/certificates — the certificate review queue. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.certificates_review',
  input: leavesInputs.queueQuery,
  operation: certificateQueue,
});
