import { engineInputs, resolve } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/resolve — the items a run would get for one relationship on a date, explained (the editor's preview). */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.resolveQuery,
  operation: resolve,
});
