import { defineHuvelaRoute } from '../../../../kernel/http';
import { notificationsInputs, setNotificationSetting } from '../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/settings — sets whether a type is on and its channels (If-Match: the version last read, 0 for the defaults). */
export default defineHuvelaRoute({
  permission: 'huvela.notifications.manage',
  input: notificationsInputs.settingInput,
  operation: setNotificationSetting,
});
