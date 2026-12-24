import { defineHuvelaRoute } from '../../../../kernel/http';
import { identifierKindsFor, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/identifier-kinds?country=BR — the identifier kinds a form offers for a country. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.countryQuery,
  operation: identifierKindsFor,
});
