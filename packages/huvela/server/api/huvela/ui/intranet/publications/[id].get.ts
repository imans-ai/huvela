import { publication, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/publications/[id] — one announcement for a reader the visibility rule lets see it. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: publicationsInputs.publicationQuery,
  operation: publication,
});
