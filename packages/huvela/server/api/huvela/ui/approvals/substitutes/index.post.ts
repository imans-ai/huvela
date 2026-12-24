import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, setSubstitute } from '../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/substitutes — names a dated Substitute for an approver. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.substituteInput,
  operation: setSubstitute,
  status: 201,
});
