import { announcementsInputs, teamConfirmations } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/**
 * GET /api/huvela/ui/intranet/team/confirmations — the line manager's announcements to confirm, or,
 * with `publicationId`, the Follow-up List of one of them for current direct reports only.
 */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: announcementsInputs.teamQuery,
  operation: teamConfirmations,
});
