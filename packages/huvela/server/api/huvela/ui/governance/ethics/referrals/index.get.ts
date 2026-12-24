import { governanceInputs, listEthicsReferrals } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/governance/ethics/referrals — the handlers' worklist of Ethics Referrals. */
export default defineHuvelaRoute({
  permission: 'huvela.ethics.handle',
  input: governanceInputs.ethicsReferralQuery,
  operation: listEthicsReferrals,
});
