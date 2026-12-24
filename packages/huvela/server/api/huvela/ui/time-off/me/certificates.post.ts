import { leavesInputs, submitMyCertificate } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/me/certificates — the person tells of a sickness or an accident and sends the certificate, now or later. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: leavesInputs.submitMineInput,
  operation: submitMyCertificate,
});
