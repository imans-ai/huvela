import { captureEvidence, captureInputs } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/evidence/[journalId] — the Capture Evidence of a punch for a holder of the protected class, with a stated reason; logged. */
export default defineHuvelaRoute({
  permission: 'huvela.protected.read',
  input: captureInputs.staffEvidenceInput,
  operation: captureEvidence,
});
