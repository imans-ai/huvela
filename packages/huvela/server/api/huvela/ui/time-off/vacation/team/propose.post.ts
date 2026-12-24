import { proposeVacation, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/team/propose — proposes vacation on a report's behalf (send an `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: programmingInputs.proposeVacationInput,
  operation: proposeVacation,
});
