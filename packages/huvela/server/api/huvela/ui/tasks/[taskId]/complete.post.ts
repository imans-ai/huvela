import { defineHuvelaRoute } from '../../../../../kernel/http';
import { completeTask, tasksInputs } from '../../../../../kernel/tasks';

/** POST /api/huvela/ui/tasks/[taskId]/complete — completes the Task with its evidence (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.use',
  input: tasksInputs.completeInput,
  operation: completeTask,
});
