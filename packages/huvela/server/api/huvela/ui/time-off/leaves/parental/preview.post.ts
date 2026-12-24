import { leavesInputs, previewParentalLeave } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/parental/preview — the pack's plan of a parental leave before it is saved. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.parentalPreviewInput,
  operation: previewParentalLeave,
});
