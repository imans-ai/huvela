import { openingsInputs, saveCriteria } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings/[id]/criteria — saves the Selection Criteria. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.criteriaInput,
  operation: saveCriteria,
});
