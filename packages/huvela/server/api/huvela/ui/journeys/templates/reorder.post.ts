import { engineInputs, reorderTemplates } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/templates/reorder — sets the order selection tries a kind's templates in. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.reorderInput,
  operation: reorderTemplates,
});
