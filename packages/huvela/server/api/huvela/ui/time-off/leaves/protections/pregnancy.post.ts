import { leavesInputs, recordPregnancyNotice } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/protections/pregnancy — HR records a pregnancy notice, confirmed at once. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.pregnancyNoticeInput,
  operation: recordPregnancyNotice,
});
