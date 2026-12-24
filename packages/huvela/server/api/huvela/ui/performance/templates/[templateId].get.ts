import { defineHuvelaRoute } from '../../../../../kernel/http';
import { templatesInputs, template } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/templates/[templateId] — one template: draft, problems, versions. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.templateRef,
  operation: template,
});
