import { leavesInputs, recordPregnancyNotice } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/me/pregnancy-notice — the person gives notice of a pregnancy; HR confirms it. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: leavesInputs.pregnancyNoticeInput,
  operation: recordPregnancyNotice,
});
