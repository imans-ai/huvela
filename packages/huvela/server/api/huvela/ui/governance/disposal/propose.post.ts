import { governanceInputs, proposeDisposal } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/disposal/propose — proposes a disposal batch of what is due now. */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.manage',
  input: governanceInputs.nothing,
  operation: proposeDisposal,
});
