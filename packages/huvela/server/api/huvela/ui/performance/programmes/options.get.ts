import { defineHuvelaRoute } from '../../../../../kernel/http';
import { programmeOptions, templatesInputs } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/programmes/options — the anchors, the packs' presets and the templates a programme may use. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.nothing,
  operation: programmeOptions,
});
