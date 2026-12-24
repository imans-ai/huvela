import { confirmGuidelines, interactionsInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/guidelines/confirm — the reader confirms the current Community Guidelines. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: interactionsInputs.confirmGuidelinesInput,
  operation: confirmGuidelines,
});
