import { obligationsInputs, recordExternalFiling } from '../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/obligations/external-filings — records an event filed outside Huvela with its receipt. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.externalFilingInput,
  operation: recordExternalFiling,
  status: 201,
});
