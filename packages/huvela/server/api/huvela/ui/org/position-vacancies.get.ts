import { defineHuvelaRoute } from '../../../../kernel/http';
import { orgPositionInputs, vacantPositions } from '../../../../areas/org';

/** GET /api/huvela/ui/org/position-vacancies — the vacant Positions on a date, for the org chart (only for HR and managers). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: orgPositionInputs.vacanciesQuery,
  operation: vacantPositions,
});
