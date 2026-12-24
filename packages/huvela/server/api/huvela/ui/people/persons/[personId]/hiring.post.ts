import { handOverHiring, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/hiring — opens a Hiring Case in `journeys` for the Person, when `journeys` takes over hiring. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.hiringHandoverInput,
  operation: handOverHiring,
  status: 201,
});
