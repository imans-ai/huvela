import { recordVacationOpening, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/openings — records the opening state of a statutory regime. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: programmingInputs.openingInput,
  operation: recordVacationOpening,
});
