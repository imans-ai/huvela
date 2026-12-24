import { leavesInputs, openCertificateFile } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/certificates/[certificateId]/file — a short-lived link to the certificate's file, with the reason the access log keeps (clinical access only). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.certificates_review',
  input: leavesInputs.openFileInput,
  operation: openCertificateFile,
});
