import { defineHuvelaRoute } from '../../../../kernel/http';
import { scales, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/scales — every Proficiency Scale family with its versions. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.nothing,
  operation: scales,
});
