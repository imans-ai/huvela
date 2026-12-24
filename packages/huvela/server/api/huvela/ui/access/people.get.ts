import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, searchPeople } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/people — Persons matching a name, for the link form. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.searchInput,
  operation: searchPeople,
});
