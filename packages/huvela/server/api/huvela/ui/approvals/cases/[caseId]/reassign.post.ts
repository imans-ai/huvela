import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { approvalsInputs, reassignStep } from '../../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/cases/[caseId]/reassign — hands a pending step, or a blocked stage, to a named person (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.manage',
  input: approvalsInputs.reassignInput,
  operation: reassignStep,
});
