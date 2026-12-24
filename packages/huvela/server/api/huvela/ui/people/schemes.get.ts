import { identifierSchemes, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/schemes — the identifier schemes offered for a country (default: the Organization's). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.schemesQuery,
  operation: identifierSchemes,
});
