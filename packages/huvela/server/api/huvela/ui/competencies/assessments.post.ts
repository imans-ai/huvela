import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, recordAssessments } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/assessments — a direct assessment of a relationship's knowledge and skill competencies, each with a note. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.assess',
  input: observationsInputs.directAssessmentInput,
  operation: recordAssessments,
});
