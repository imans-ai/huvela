import { defineHuvelaRoute } from '../../../../kernel/http';
import { listCostCentres, orgStructureInputs } from '../../../../areas/org';

/** GET /api/huvela/ui/org/cost-centres — the Cost Centres, active on a date unless `includeInactive`. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: orgStructureInputs.costCentresQuery,
  operation: listCostCentres,
});
