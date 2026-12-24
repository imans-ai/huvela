import { requisitionChoices, requisitionsInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/requisitions/choices — what the requisition form offers the viewer. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.nothing,
  operation: requisitionChoices,
});
