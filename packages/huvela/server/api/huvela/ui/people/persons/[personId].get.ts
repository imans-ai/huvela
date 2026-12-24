import { personRecord, personsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId] — the Person Record frame: header and the tabs the viewer may open. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.personQuery,
  operation: personRecord,
});
