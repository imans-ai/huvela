import { programVacation, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/program — programs vacation for a person (send an `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.program',
  input: programmingInputs.programVacationInput,
  operation: programVacation,
});
