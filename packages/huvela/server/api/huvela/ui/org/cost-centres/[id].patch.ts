import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveCostCentre, orgStructureInputs } from '../../../../../areas/org';

/** PATCH /api/huvela/ui/org/cost-centres/[id] — changes a Cost Centre, its end date included (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.costCentreChange,
  operation: saveCostCentre,
});
