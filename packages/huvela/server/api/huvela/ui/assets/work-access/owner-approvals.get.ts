import { ownerApprovalsDue, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.work_access.review',
  input: workAccessInputs.nothing,
  operation: ownerApprovalsDue,
});
