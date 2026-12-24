import { leavesInputs, linkContinuation } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/absences/[absenceId]/continuation — links the absence to an earlier spell of the same cause, or removes the link (clinical access only). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.certificates_review',
  input: leavesInputs.continuationInput,
  operation: linkContinuation,
});
