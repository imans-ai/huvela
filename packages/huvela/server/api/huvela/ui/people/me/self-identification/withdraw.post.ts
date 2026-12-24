import { withdrawSelfIdentification, protectedInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/self-identification/withdraw — withdraws my consent: every answer is cleared (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: protectedInputs.noInput,
  operation: withdrawSelfIdentification,
});
