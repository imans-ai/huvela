import { addDesignationEvidence, dependantsInputs } from '../../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/designations/[id]/evidence — attaches evidence I uploaded to one of my Designations (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.addEvidenceInput,
  operation: addDesignationEvidence,
});
