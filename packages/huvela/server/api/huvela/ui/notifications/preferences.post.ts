import { defineHuvelaRoute } from '../../../../kernel/http';
import { notificationsInputs, setNotificationPreference } from '../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/preferences — mutes channels of an optional type for the current person. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.preferenceInput,
  operation: setNotificationPreference,
});
