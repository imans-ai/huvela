import { openOpening, openingsInputs } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings — opens an Opening on an authorised requisition. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.openInput,
  operation: openOpening,
});
