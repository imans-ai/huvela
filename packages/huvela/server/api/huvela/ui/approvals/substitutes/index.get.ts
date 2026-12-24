import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, listSubstitutes } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/substitutes — the viewer's Substitutes (every one for a manager of approvals), one page at a time. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.substitutesQuery,
  operation: listSubstitutes,
});
