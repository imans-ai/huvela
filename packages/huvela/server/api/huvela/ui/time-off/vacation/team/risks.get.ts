import { vacationRisks, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/team/risks — your reports' vacation at risk. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: programmingInputs.withLens(programmingInputs.scopeShape, 'team'),
  operation: vacationRisks,
});
