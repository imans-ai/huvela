import { vacationOpening, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/openings/[relationshipId] — the opening state of a relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.terminationCheckInput.pick({ relationshipId: true }),
  operation: vacationOpening,
});
