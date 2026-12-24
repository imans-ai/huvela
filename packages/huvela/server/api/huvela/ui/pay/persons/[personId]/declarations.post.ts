import { payTaxInputs, saveDeclaration } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/persons/[personId]/declarations — records a Pay Declaration for a period (If-Match to replace one). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.manage',
  input: payTaxInputs.declarationInput,
  operation: saveDeclaration,
});
