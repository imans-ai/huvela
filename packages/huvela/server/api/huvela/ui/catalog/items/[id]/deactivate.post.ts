import { catalogInputs, deactivateCatalogItem } from '../../../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/catalog/items/[id]/deactivate — stops offering an Organization Item from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.manage',
  input: catalogInputs.deactivateInput,
  operation: deactivateCatalogItem,
});
