import { defineHuvelaRoute } from '../../../../../kernel/http';
import { checklist, tasksInputs } from '../../../../../kernel/tasks';

/** GET /api/huvela/ui/tasks/lists/[listId] — one Checklist with its Tasks. */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.use',
  input: tasksInputs.listQuery,
  operation: checklist,
});
