import { issuers, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/issuers — the active Issuers the actor speaks for. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: publicationsInputs.issuersQuery,
  operation: issuers,
});
