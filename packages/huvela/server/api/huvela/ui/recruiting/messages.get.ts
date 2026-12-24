import { candidaciesInputs, messagesOf } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/messages?candidacyId= — the Messages of a Candidacy, for its recruiters. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.byCandidacy,
  operation: messagesOf,
});
