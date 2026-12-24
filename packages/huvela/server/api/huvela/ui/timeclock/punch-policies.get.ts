import { captureInputs, punchPolicies } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/punch-policies — the current Punch Policy of every Establishment that has one. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: captureInputs.nothing,
  operation: punchPolicies,
});
