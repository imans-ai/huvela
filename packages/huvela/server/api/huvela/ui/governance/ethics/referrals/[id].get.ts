import { getEthicsReferral, governanceInputs } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/governance/ethics/referrals/[id] — one Ethics Referral, with its text. */
export default defineHuvelaRoute({
  permission: 'huvela.ethics.handle',
  input: governanceInputs.byId,
  operation: getEthicsReferral,
});
