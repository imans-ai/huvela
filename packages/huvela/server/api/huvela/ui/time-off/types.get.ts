import { absenceTypes, typesInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/types — the Absence Types a Legal Entity offers on a date (pack and Organization types). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: typesInputs.typesQuery,
  operation: absenceTypes,
});
