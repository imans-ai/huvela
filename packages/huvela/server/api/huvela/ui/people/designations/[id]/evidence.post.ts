import { addDesignationEvidence, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/designations/[id]/evidence — attaches an evidence Document (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.addEvidenceInput,
  operation: addDesignationEvidence,
});
