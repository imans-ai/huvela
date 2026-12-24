import { governanceInputs, placeHold } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/holds — places a Legal Hold. */
export default defineHuvelaRoute({
  permission: 'huvela.holds.manage',
  input: governanceInputs.holdInput,
  operation: placeHold,
  status: 201,
});
