import { governanceInputs, consentProofs } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/consents/proofs — the Acceptances a Person gave, to prove a consent. */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.proofsQuery,
  operation: consentProofs,
});
