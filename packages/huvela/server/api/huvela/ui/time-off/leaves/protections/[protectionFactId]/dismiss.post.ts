import { dismissProtectionFact, leavesInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/protections/[protectionFactId]/dismiss — HR sets a proposed Protection Fact aside, with the reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.protectionDismissInput,
  operation: dismissProtectionFact,
});
