import { defineHuvelaRoute } from '../../../../kernel/http';
import { searchTaskOwners, tasksInputs } from '../../../../kernel/tasks';

/** GET /api/huvela/ui/tasks/people — people matching a name, for reassigning a Task. */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.manage',
  input: tasksInputs.searchInput,
  operation: searchTaskOwners,
});
