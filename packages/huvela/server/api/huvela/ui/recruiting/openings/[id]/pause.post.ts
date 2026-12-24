import { openingsInputs, pauseOpening } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings/[id]/pause — pauses an Opening. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.withReason,
  operation: pauseOpening,
});
