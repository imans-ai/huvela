import { hiringInputs, formalize } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/hiring/formalize — confirms a ready case's relationship (If-Match: the case's version). */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.manage',
  input: hiringInputs.formalizeInput,
  operation: formalize,
});
