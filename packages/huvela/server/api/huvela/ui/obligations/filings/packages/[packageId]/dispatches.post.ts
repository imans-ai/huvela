import { obligationsInputs, recordDispatch } from '../../../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/filings/packages/[packageId]/dispatches — records how a package left Huvela (no transmission). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.dispatchInput,
  operation: recordDispatch,
  status: 201,
});
