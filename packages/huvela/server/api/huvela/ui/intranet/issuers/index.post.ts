import { saveIssuer, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/issuers — creates an Issuer the actor speaks for. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: publicationsInputs.createIssuerInput,
  operation: saveIssuer,
  status: 201,
});
