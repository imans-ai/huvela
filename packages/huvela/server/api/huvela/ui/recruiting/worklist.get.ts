import { openingsInputs, recruitingWorklist } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/worklist — the recruiter's worklist. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: openingsInputs.nothing,
  operation: recruitingWorklist,
});
