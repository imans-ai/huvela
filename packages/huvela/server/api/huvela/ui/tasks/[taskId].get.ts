import { defineHuvelaRoute } from '../../../../kernel/http';
import { taskDetail, tasksInputs } from '../../../../kernel/tasks';

/** GET /api/huvela/ui/tasks/[taskId] — one Task with its evidence, its Checklist and what the viewer may do. */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.use',
  input: tasksInputs.taskQuery,
  operation: taskDetail,
});
