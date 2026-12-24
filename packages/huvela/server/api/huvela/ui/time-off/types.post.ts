import { saveAbsenceType, typesInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/time-off/types — saves an Organization type (new, or a new version from a date) or a pack type's manager visibility (send `If-Match` for an existing one). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.configure',
  input: typesInputs.saveTypeInput,
  operation: saveAbsenceType,
});
