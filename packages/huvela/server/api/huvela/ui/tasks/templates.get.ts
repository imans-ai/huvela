import { defineHuvelaRoute } from '../../../../kernel/http';
import { listTemplates, tasksInputs } from '../../../../kernel/tasks';

/** GET /api/huvela/ui/tasks/templates — every Task Template with its versions (read-only). */
export default defineHuvelaRoute({
  permission: 'huvela.tasks.manage',
  input: tasksInputs.empty,
  operation: listTemplates,
});
