import { acceptVacationChoices, programmingInputs } from '../../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/vacation/me/programmings/[programmingId]/accept — completes your vacation once you accepted the agreement to your choices. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: programmingInputs.programmingRef,
  operation: acceptVacationChoices,
});
