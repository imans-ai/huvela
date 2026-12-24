import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reassignTask, tasksInputs } from '../../../../../kernel/tasks';

/** POST /api/huvela/ui/tasks/[taskId]/reassign — hands the Task to a named person (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.manage',
  input: tasksInputs.reassignInput,
  operation: reassignTask,
});
