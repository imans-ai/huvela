import { mySelfIdentification, protectedInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/self-identification — my Voluntary Self-identification; nobody else reads it. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: protectedInputs.noInput,
  operation: mySelfIdentification,
});
