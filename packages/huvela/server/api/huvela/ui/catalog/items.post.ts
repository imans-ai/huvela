import { addCatalogItem, catalogInputs } from '../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/catalog/items — adds an Organization Item to a kind. */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.manage',
  input: catalogInputs.itemInput,
  operation: addCatalogItem,
  status: 201,
});
