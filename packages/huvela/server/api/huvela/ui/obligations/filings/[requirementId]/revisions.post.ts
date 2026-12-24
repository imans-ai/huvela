import { obligationsInputs, rebuildRevision } from '../../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/filings/[requirementId]/revisions — builds a new Fact Notice revision (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.rebuildInput,
  operation: rebuildRevision,
  status: 201,
});
