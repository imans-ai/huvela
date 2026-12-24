import { candidaciesInputs, markCannotBeInformed } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/messages/cannot-inform — marks a closed Candidacy as one that cannot be informed. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.cannotInformInput,
  operation: markCannotBeInformed,
});
