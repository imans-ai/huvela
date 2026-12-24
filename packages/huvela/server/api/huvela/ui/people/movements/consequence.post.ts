import { movementConsequence, movementsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/movements/consequence — what a Movement as the form holds it would do, saving nothing: validation, before and after per fact group, the pack's review, closed periods touched and who would decide. */
export default defineHuvelaRoute({
  permission: 'huvela.movements.request',
  input: movementsInputs.proposeInput,
  operation: movementConsequence,
});
