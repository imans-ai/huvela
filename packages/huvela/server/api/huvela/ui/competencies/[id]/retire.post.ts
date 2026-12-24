import { defineHuvelaRoute } from '../../../../../kernel/http';
import { retireCompetency, competenciesInputs } from '../../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/[id]/retire — stops offering a competency (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: competenciesInputs.competencyRetire,
  operation: retireCompetency,
});
