import { leavesInputs, reviewCertificate } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/certificates/[certificateId]/review — accepts a certificate's administrative facts, asks for information or refuses (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.certificates_review',
  input: leavesInputs.reviewInput,
  operation: reviewCertificate,
});
