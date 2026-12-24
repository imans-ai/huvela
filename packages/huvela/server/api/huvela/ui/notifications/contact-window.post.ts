import { defineHuvelaRoute } from '../../../../kernel/http';
import { notificationsInputs, setContactWindowRelaxed } from '../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/contact-window — relaxes the Contact Window where the pack lets it, or restores it (If-Match: the version last read, 0 while never changed). */
export default defineHuvelaRoute({
  permission: 'huvela.notifications.manage',
  input: notificationsInputs.contactRelaxedInput,
  operation: setContactWindowRelaxed,
});
