import { defineHuvelaRoute } from '../../../../kernel/http';
import { myNotificationPreferences, notificationsInputs } from '../../../../kernel/notifications';

/** GET /api/huvela/ui/notifications/preferences — the current person's preferences per type. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.none,
  operation: myNotificationPreferences,
});
