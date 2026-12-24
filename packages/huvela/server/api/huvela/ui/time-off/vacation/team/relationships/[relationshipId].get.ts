import { vacationOf, programmingInputs } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/team/relationships/[relationshipId] — a report's vacation. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: programmingInputs.withLens(programmingInputs.relationshipShape, 'team'),
  operation: vacationOf,
});
