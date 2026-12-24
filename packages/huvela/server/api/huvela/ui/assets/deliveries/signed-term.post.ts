import { storeSignedTerm, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/deliveries/signed-term — stores the signed printout of a term. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.signedTermInput,
  operation: storeSignedTerm,
});
