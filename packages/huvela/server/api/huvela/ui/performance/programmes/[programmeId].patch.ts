import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveProgramme, templatesInputs } from '../../../../../areas/performance';

/** PATCH /api/huvela/ui/performance/programmes/[programmeId] — replaces a Review Programme (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.configure',
  input: templatesInputs.programmeChange,
  operation: saveProgramme,
});
