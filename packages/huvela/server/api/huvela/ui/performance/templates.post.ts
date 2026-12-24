import { defineHuvelaRoute } from '../../../../kernel/http';
import { templatesInputs, saveTemplateDraft } from '../../../../areas/performance';

/** POST /api/huvela/ui/performance/templates — creates a Review Template with its draft. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.templateDraftInput,
  operation: saveTemplateDraft,
  status: 201,
});
