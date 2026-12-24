import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { templatesInputs, previewForm } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/templates/[templateId]/preview — the form one Relation answers under the draft. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.previewQuery,
  operation: previewForm,
});
