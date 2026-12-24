import { governanceInputs, takeUpEthicsReferral } from '../../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/ethics/referrals/[id]/take-up — takes a referral up into the channel's procedure (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.ethics.handle',
  input: governanceInputs.byId,
  operation: takeUpEthicsReferral,
});
