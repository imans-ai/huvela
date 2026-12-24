import { catalogInputs, catalogKindDetail } from '../../../../../kernel/catalog';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/catalog/kinds/[kind] — a kind's official tables per pack and its Organization Items. */
export default defineHuvelaRoute({
  permission: 'huvela.catalog.view',
  input: catalogInputs.kindQuery,
  operation: catalogKindDetail,
});
