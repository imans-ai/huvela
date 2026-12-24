import { defineHuvelaRoute } from '../../../../../kernel/http';
import { templatesInputs, saveTemplateDraft } from '../../../../../areas/performance';

/** PATCH /api/huvela/ui/performance/templates/[templateId] — replaces the draft (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.templateDraftChange,
  operation: saveTemplateDraft,
});
