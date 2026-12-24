import { vacationRisks, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/risks — vacation at risk, by bucket. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.withLens(programmingInputs.scopeShape, 'hr'),
  operation: vacationRisks,
});
