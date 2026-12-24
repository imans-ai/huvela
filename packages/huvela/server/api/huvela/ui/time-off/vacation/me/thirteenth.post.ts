import { electThirteenthAdvance, programmingInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/thirteenth — asks for the 13th-salary advance with your vacation this year. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.electInput,
  operation: electThirteenthAdvance,
});
