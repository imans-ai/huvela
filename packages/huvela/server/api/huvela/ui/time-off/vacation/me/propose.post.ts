import { proposeVacation, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/propose — proposes your vacation (send an `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.proposeVacationInput,
  operation: proposeVacation,
});
