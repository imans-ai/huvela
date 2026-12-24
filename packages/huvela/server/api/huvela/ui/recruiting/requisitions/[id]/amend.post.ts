import { amendRequisition, requisitionsInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions/[id]/amend — amends a submitted or authorised requisition. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.amendInput,
  operation: amendRequisition,
});
