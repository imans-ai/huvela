import { opening, openingsInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/openings/[id] — one Opening, with its team, stages and criteria. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: openingsInputs.byId,
  operation: opening,
});
