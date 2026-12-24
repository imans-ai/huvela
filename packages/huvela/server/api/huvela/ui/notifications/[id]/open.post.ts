import { defineHuvelaRoute } from '../../../../../kernel/http';
import { notificationsInputs, openNotification } from '../../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/[id]/open — opens one of the current person's Notifications and marks it read. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.byId,
  operation: openNotification,
});
