import { candidaciesInputs, recordMessageSent } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/messages/[id]/sent — records a Message as sent outside Huvela. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.sentInput,
  operation: recordMessageSent,
});
