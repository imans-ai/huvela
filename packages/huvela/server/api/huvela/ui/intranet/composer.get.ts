import { composer, interactionsInputs } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/intranet/composer — where the reader may post, and whether the guidelines or a restriction stand in the way. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.composerQuery,
  operation: composer,
});
