import { placementInputs, placementOf } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/placement — where the Person's relationships the viewer may see sit: work setting, assignment, Cost Allocation and Reporting Line, with their history. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: placementInputs.placementQuery,
  operation: placementOf,
});
