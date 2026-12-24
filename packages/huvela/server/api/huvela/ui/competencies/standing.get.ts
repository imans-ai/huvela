import { defineHuvelaRoute } from '../../../../kernel/http';
import { standingOfPerson, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/standing — the Competency Standing of each relationship of a Person the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.personStandingQuery,
  operation: standingOfPerson,
});
