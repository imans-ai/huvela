import { defineHuvelaRoute } from '../../../../kernel/http';
import { orgPositionInputs, positionChoices } from '../../../../areas/org';

/** GET /api/huvela/ui/org/position-choices — the Positions the Position picker offers on a date (vacancies only for HR and managers). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: orgPositionInputs.positionChoicesQuery,
  operation: positionChoices,
});
