import { draftRequisition, requisitionsInputs } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions — creates or edits a draft requisition. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.draftInput,
  operation: draftRequisition,
});
