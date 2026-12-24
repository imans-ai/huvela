import { formalitiesInputs, waiveFormality } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/formalities/[formalityId]/waive — waives a step, with the reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: formalitiesInputs.waiveInput,
  operation: waiveFormality,
});
