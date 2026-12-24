import { defineHuvelaRoute } from '../../../../kernel/http';
import { competencyDetail, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/[id] — one competency with its versions (`?version=` shows an older one). */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.competencyQuery,
  operation: competencyDetail,
});
