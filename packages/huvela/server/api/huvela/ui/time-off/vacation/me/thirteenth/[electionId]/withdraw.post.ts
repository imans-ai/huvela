import { withdrawThirteenthAdvance, programmingInputs } from '../../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/thirteenth/[electionId]/withdraw — withdraws the 13th-advance election (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.electionRef,
  operation: withdrawThirteenthAdvance,
});
