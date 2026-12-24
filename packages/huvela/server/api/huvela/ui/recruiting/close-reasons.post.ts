import { configurationInputs, saveCloseReason } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/close-reasons — adds, renames, retires or reactivates a close reason. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: configurationInputs.closeReasonInput,
  operation: saveCloseReason,
});
