import { completeFormality, formalitiesInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/formalities/[formalityId]/complete — records a step done outside Huvela, with evidence (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: formalitiesInputs.completeInput,
  operation: completeFormality,
});
