import { announcementsInputs, confirmReading } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/confirmations/[publicationId]/confirm — the reader confirms the version shown (send If-Match with the request's version). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: announcementsInputs.confirmInput,
  operation: confirmReading,
});
