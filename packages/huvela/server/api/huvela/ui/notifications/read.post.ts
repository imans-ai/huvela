import { defineHuvelaRoute } from '../../../../kernel/http';
import { markNotificationsRead, notificationsInputs } from '../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/read — marks the current person's Notifications read: the ones named, or all. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.readInput,
  operation: markNotificationsRead,
});
