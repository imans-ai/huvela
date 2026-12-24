import { defineHuvelaRoute } from '../../../../kernel/http';
import { pendingTasks, tasksInputs } from '../../../../kernel/tasks';

/** GET /api/huvela/ui/tasks/mine — the Tasks the current person can do now (a source of the Inbox). */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.use',
  input: tasksInputs.empty,
  operation: pendingTasks,
});
