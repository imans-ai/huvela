import { engineInputs, templates } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/templates — the Journey Templates in selection order. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.templatesQuery,
  operation: templates,
});
