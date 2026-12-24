import { hiringInputs, reviewSection } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/sections/review — accepts or returns a section (If-Match: the section's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.reviewSectionInput,
  operation: reviewSection,
});
