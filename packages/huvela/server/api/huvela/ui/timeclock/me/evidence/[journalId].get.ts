import { captureEvidence, captureInputs } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/me/evidence/[journalId] — what was captured at one of my punches (coordinates, address); the read is logged. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: captureInputs.myEvidenceInput,
  operation: captureEvidence,
});
