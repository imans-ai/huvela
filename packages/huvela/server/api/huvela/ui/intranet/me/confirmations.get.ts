import { announcementsInputs, myConfirmations } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/me/confirmations — what I was asked to confirm, what I confirmed, and attestations about me. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: announcementsInputs.myConfirmationsQuery,
  operation: myConfirmations,
});
