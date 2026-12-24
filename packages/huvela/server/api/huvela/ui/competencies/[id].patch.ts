import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveCompetency, competenciesInputs } from '../../../../areas/competencies';

/** PATCH /api/huvela/ui/competencies/[id] — writes the next version of a competency (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: competenciesInputs.competencyChange,
  operation: saveCompetency,
});
