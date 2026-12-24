import { recordSelfIdentification, protectedInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/people/me/self-identification — answers or declines questions of my Voluntary Self-identification (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: protectedInputs.recordSelfIdentificationInput,
  operation: recordSelfIdentification,
});
