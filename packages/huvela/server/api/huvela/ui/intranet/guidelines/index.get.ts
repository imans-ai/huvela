import { guidelines, interactionsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/guidelines — the current Community Guidelines and whether the reader confirmed them. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.guidelinesQuery,
  operation: guidelines,
});
