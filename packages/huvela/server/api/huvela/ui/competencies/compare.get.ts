import { defineHuvelaRoute } from '../../../../kernel/http';
import { compare, observationsInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/compare — a relationship's standing against another Job's profile, per competency. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.compareQuery,
  operation: compare,
});
