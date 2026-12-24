import { hiringInputs, submitSection } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/mine/sections — the hire sends a section of their own case (If-Match: the section's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.participate',
  input: hiringInputs.submitSectionInput,
  operation: submitSection,
});
