import { openings, openingsInputs } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/openings — the Openings the viewer reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: openingsInputs.listQuery,
  operation: openings,
});
