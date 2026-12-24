import { myOpenings, openingsInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/openings/mine — the Openings the viewer works on today. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: openingsInputs.nothing,
  operation: myOpenings,
});
