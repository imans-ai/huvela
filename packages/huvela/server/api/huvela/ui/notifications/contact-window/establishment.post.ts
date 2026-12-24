import { defineHuvelaRoute } from '../../../../../kernel/http';
import { notificationsInputs, setEstablishmentContactWindow } from '../../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/contact-window/establishment — sets an Establishment's working window, no single window, or the default (If-Match: the version last read, 0 for the default). */
export default defineHuvelaRoute({
  permission: 'huvela.notifications.manage',
  input: notificationsInputs.establishmentWindowInput,
  operation: setEstablishmentContactWindow,
});
