import { vacationOf, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/relationships/[relationshipId] — a relationship's vacation. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.withLens(programmingInputs.relationshipShape, 'hr'),
  operation: vacationOf,
});
