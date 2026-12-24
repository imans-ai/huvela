import { announcementsInputs, confirmReading } from '../../../../../../../areas/intranet';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../../../kernel/http';

/**
 * POST /api/huvela/ui/intranet/kiosk/confirmations/[publicationId]/confirm — at an enrolled kiosk,
 * the worker its PIN identifies confirms the version shown (send If-Match with the request's
 * version). A Device holds no Host Permission: the operation admits only the device principal of
 * `intranet.read_confirmation`.
 */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: announcementsInputs.kioskConfirmInput,
  operation: confirmReading,
});
