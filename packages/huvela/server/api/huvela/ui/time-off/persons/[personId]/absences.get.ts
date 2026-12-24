import { absencesInputs, absencesOfPerson } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/persons/[personId]/absences — the Person Record's time-off tab. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: absencesInputs.personRef,
  operation: absencesOfPerson,
});
