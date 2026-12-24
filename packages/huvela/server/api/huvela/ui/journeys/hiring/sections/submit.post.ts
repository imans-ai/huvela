import { hiringInputs, submitSection } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/sections/submit — HR enters a section for the hire (assisted entry; If-Match: the section's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.submitSectionInput,
  operation: submitSection,
});
