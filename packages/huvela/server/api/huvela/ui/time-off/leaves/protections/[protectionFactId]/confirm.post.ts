import { confirmProtectionFact, leavesInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/protections/[protectionFactId]/confirm — HR confirms a proposed Protection Fact (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.protectionDecisionInput,
  operation: confirmProtectionFact,
});
