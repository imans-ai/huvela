import { catalogInputs, catalogItems } from '../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/catalog/items — the items of a kind offered on a date, for a Legal Entity or the whole Organization (a form's options). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: catalogInputs.itemsQuery,
  operation: catalogItems,
});
