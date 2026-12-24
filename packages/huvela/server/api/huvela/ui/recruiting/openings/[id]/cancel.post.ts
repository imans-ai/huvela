import { cancelOpening, openingsInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings/[id]/cancel — cancels an Opening. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.withReason,
  operation: cancelOpening,
});
