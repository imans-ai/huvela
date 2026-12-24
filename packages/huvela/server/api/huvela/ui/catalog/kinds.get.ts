import { catalogInputs, catalogKindList } from '../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/catalog/kinds — every Catalog Kind, with how many Organization Items it holds. */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.view',
  input: catalogInputs.kindsQuery,
  operation: catalogKindList,
});
