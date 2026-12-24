import { governanceInputs, liftHold } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/holds/[id]/lift — lifts a Legal Hold (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.holds.manage',
  input: governanceInputs.liftInput,
  operation: liftHold,
});
