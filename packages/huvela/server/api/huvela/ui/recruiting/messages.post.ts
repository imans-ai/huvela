import { candidaciesInputs, prepareMessage } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/messages — prepares a Message to send outside Huvela. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.prepareInput,
  operation: prepareMessage,
});
