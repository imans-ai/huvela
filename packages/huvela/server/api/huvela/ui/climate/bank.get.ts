import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';
import { bankItems, surveysInputs } from '../../../../areas/climate';

/** GET /api/huvela/ui/climate/bank — the Question Bank: shipped items and the Organization's. */
export default defineHuvelaRoute({
  permission: ANY_SESSION, // The operation checks view (survey editor) or manage (bank).
  input: surveysInputs.empty,
  operation: bankItems,
});
