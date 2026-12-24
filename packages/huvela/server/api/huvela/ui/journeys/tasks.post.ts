import { engineInputs, addTask } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/tasks — adds an ad hoc Task to a Journey. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.addTaskInput,
  operation: addTask,
});
