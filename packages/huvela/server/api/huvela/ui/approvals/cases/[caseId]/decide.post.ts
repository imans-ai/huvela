import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { approvalsInputs, decideCase } from '../../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/cases/[caseId]/decide — decides the viewer's step (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.decideInput,
  operation: decideCase,
});
