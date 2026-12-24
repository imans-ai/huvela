import { announcementsInputs, remindPending } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/confirmations/[publicationId]/remind — the publishing team's one manual reminder for the version asked. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.announce',
  input: announcementsInputs.remindInput,
  operation: remindPending,
});
