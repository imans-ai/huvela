import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { approvalsInputs, endSubstitute } from '../../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/substitutes/[id]/end — ends a Substitute early (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.substituteEnd,
  operation: endSubstitute,
});
