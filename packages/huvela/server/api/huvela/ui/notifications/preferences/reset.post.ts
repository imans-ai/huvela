import { defineHuvelaRoute } from '../../../../../kernel/http';
import { notificationsInputs, resetPreference } from '../../../../../kernel/notifications';

/** POST /api/huvela/ui/notifications/preferences/reset — back to the Organization's default, for one type or a category. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: notificationsInputs.resetPreferenceInput,
  operation: resetPreference,
});
