import { saveIssuer, publicationsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/intranet/issuers/[id] — renames an Issuer or changes its review setting (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: publicationsInputs.updateIssuerInput,
  operation: saveIssuer,
});
