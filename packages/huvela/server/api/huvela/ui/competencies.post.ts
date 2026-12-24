import { defineHuvelaRoute } from '../../../kernel/http';
import { saveCompetency, competenciesInputs } from '../../../areas/competencies';

/** POST /api/huvela/ui/competencies — creates a competency and its first version. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: competenciesInputs.competencyInput,
  operation: saveCompetency,
  status: 201,
});
