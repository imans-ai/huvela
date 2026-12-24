import { defineHuvelaRoute } from '../../../../kernel/http';
import { scheduleChoices, arrangementsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/schedule-choices — what the Movement step offers: schedules for a Legal Entity, Crews of an Establishment. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: arrangementsInputs.choicesQuery,
  operation: scheduleChoices,
});
