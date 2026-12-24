import { myVacation, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/me — your own vacation: lots, deadlines, programmings, the 13th-advance election. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.empty,
  operation: myVacation,
});
