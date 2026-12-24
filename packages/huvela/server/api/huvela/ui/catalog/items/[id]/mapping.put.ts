import { catalogInputs, mapCatalogItem } from '../../../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PUT /api/huvela/ui/catalog/items/[id]/mapping — maps an Organization Item to an Official Item, or removes the mapping (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.manage',
  input: catalogInputs.mapInput,
  operation: mapCatalogItem,
});
