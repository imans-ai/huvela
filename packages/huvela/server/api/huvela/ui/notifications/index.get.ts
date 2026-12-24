import { defineHuvelaRoute } from '../../../../kernel/http';
import { myNotifications, notificationsInputs } from '../../../../kernel/notifications';

/** GET /api/huvela/ui/notifications — the current person's Notifications, newest first, with the unread count. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.listQuery,
  operation: myNotifications,
});
