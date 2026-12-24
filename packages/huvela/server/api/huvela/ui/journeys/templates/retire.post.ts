import { engineInputs, retireTemplate } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/templates/retire — retires a template. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.retireInput,
  operation: retireTemplate,
});
