import { endIssuer, publicationsInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/issuers/[id]/end — ends an Issuer (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: publicationsInputs.idInput,
  operation: endIssuer,
});
