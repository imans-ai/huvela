import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, setAway } from '../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/away — names one Substitute for every Request Type while the viewer is away. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.awayInput,
  operation: setAway,
  status: 201,
});
