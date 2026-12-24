import { captureInputs, savePunchPolicy } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PUT /api/huvela/ui/timeclock/punch-policies — a new version of an Establishment's Punch Policy (send `If-Match` with the version read, 0 for none). */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: captureInputs.savePolicyInput,
  operation: savePunchPolicy,
});
