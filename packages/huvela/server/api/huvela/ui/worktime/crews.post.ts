import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveCrew, arrangementsInputs } from '../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/crews — creates a Crew at an Establishment. */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.crewInput,
  operation: saveCrew,
  status: 201,
});
