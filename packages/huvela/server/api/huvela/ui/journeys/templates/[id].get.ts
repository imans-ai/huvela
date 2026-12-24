import { engineInputs, template } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/templates/[id] — one Journey Template with its draft, versions and the action catalogue. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.byId,
  operation: template,
});
