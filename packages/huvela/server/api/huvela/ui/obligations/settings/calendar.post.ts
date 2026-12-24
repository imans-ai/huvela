import { obligationsInputs, startObligationsCalendar } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/settings/calendar — starts the register of every active Legal Entity from a month. */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.configure',
  input: obligationsInputs.startCalendarInput,
  operation: startObligationsCalendar,
});
