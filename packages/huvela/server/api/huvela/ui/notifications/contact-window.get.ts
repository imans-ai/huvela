import { defineHuvelaRoute } from '../../../../kernel/http';
import { contactWindowSettings, notificationsInputs } from '../../../../kernel/notifications';

/** GET /api/huvela/ui/notifications/contact-window — whether the Contact Window is relaxed, and every active Establishment's window. */
export default defineHuvelaRoute({
  permission: 'huvela.notifications.manage',
  input: notificationsInputs.none,
  operation: contactWindowSettings,
});
