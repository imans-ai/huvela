import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveCostCentre, orgStructureInputs } from '../../../../areas/org';

/** POST /api/huvela/ui/org/cost-centres — creates a Cost Centre. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.costCentreInput,
  operation: saveCostCentre,
  status: 201,
});
