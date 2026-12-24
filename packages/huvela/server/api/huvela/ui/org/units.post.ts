import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveUnit, orgStructureInputs } from '../../../../areas/org';

/** POST /api/huvela/ui/org/units — creates a unit, open from `validFrom`. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.unitInput,
  operation: saveUnit,
  status: 201,
});
