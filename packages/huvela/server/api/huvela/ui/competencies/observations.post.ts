import { defineHuvelaRoute } from '../../../../kernel/http';
import { declare, observationsInputs } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/observations — the signed-in person declares an Observation of their own (no level). */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.declareInput,
  operation: declare,
});
