import { engineInputs, saveTemplateDraft } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/templates — creates a Journey Template or saves its draft. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.configure',
  input: engineInputs.saveDraftInput,
  operation: saveTemplateDraft,
});
