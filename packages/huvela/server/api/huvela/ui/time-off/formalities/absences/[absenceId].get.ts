import { formalitiesInputs, formalitiesOfAbsence } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/formalities/absences/[absenceId] — the Formalities of one absence. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: formalitiesInputs.absenceRef,
  operation: formalitiesOfAbsence,
});
