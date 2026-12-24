import { governanceInputs, recordConsent } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/consents — records a consent to an optional purpose, proved by an Acceptance or by evidence staff recorded. */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.consentInput,
  operation: recordConsent,
  status: 201,
});
