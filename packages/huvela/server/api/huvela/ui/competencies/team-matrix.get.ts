import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, teamMatrix } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/team-matrix — the manager's current reports × knowledge and skill competencies; no totals, no order but by name. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: observationsInputs.teamMatrixQuery,
  operation: teamMatrix,
});
