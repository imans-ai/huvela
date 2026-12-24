import { leavesInputs, submitCertificate } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/certificates — HR hands in a certificate about someone (a scanned paper, one a manager passed on). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.submitInput,
  operation: submitCertificate,
});
