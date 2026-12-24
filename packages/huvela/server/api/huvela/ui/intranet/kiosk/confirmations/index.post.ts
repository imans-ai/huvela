import { announcementsInputs, kioskConfirmations } from '../../../../../../areas/intranet';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../../kernel/http';

/**
 * POST /api/huvela/ui/intranet/kiosk/confirmations — at an enrolled kiosk, what the worker its PIN
 * identifies still has to confirm. A Device holds no Host Permission: the operation admits only
 * the device principal of `intranet.read_confirmation`.
 */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: announcementsInputs.kioskConfirmationsInput,
  operation: kioskConfirmations,
});
