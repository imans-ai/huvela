import { engineInputs, bindRole } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/roles — binds a Journey Role to a Person. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.bindRoleInput,
  operation: bindRole,
});
