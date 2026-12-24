import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveProgramme, templatesInputs } from '../../../../areas/performance';

/** POST /api/huvela/ui/performance/programmes — creates a Review Programme, as a draft. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.programmeInput,
  operation: saveProgramme,
  status: 201,
});
