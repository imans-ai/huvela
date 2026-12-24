import { referCharge, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/occurrences/charge — refers a possible charge to payroll (never a deduction). */
export default defineHuvelaRoute({
  permission: 'huvela.assets.charge_refer',
  input: equipmentInputs.chargeInput,
  operation: referCharge,
  status: 201,
});
