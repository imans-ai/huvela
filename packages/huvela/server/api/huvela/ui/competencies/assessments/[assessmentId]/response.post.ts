import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { observationsInputs, respondToAssessment } from '../../../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/assessments/[assessmentId]/response — the assessed person answers a direct assessment, once. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.responseInput,
  operation: respondToAssessment,
});
