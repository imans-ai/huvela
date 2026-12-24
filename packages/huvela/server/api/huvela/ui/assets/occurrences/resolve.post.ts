import { resolveOccurrence, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/occurrences/resolve — records the outcome of an occurrence. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.resolveInput,
  operation: resolveOccurrence,
});
