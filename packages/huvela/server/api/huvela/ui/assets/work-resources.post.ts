import { saveWorkResource, workAccessInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-resources — creates or changes a Work Resource. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.configure',
  input: workAccessInputs.resourceInput,
  operation: saveWorkResource,
});
