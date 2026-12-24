import { defineHuvelaRoute } from '../../../../kernel/http';
import { myCompetencies, observationsInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/mine — the signed-in person's standing, Observations and Reference Person labels. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: observationsInputs.nothing,
  operation: myCompetencies,
});
