import { approveFilingPackage, obligationsInputs } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/filings/packages — approves ready revisions as one filing package. */
export default defineHuvelaRoute({
  permission: 'huvela.filings.approve',
  input: obligationsInputs.packageInput,
  operation: approveFilingPackage,
  status: 201,
});
