import { defineHuvelaRoute } from '../../../../kernel/http';
import { notificationSettings, notificationsInputs } from '../../../../kernel/notifications';

/** GET /api/huvela/ui/notifications/settings — every Notification type with the Organization's setting. */
export default defineHuvelaRoute({
  permission: 'huvela.notifications.manage',
  input: notificationsInputs.none,
  operation: notificationSettings,
});
