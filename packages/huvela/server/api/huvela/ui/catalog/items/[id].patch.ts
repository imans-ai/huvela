import { catalogInputs, relabelCatalogItem } from '../../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/catalog/items/[id] — replaces an Organization Item's labels (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.manage',
  input: catalogInputs.relabelInput,
  operation: relabelCatalogItem,
});
