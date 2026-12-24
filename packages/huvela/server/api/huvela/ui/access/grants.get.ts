import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, searchGrants } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/grants — one page of Grants, searched by holder or profile and filtered by state, profile, kind and Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.grantSearch,
  operation: searchGrants,
});
