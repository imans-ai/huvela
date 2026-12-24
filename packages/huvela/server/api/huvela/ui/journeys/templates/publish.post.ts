import { engineInputs, publishTemplate } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/templates/publish — publishes a template's draft as its next version. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.publishInput,
  operation: publishTemplate,
});
