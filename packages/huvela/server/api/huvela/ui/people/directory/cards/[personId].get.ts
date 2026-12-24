import { directoryCard, directoryInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory/cards/[personId] — the card of one colleague. */
export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.cardQuery,
  operation: directoryCard,
});
