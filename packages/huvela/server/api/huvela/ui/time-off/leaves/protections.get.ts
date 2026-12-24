import { leavesInputs, protections } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/leaves/protections — the leave-derived Protection Facts of a relationship, on a date or all of them. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: leavesInputs.protectionsQuery,
  operation: protections,
});
