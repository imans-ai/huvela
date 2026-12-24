import { defineHuvelaRoute } from '../../../../kernel/http';
import { observations, observationsInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/observations — a Person's Competency Observations and Reference Person labels the viewer may read. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.personObservationsQuery,
  operation: observations,
});
