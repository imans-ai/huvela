import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveCrew, arrangementsInputs } from '../../../../../areas/worktime';

/** PATCH /api/huvela/ui/worktime/crews/[id] — changes a Crew (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.crewChange,
  operation: saveCrew,
});
