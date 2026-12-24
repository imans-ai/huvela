import { listPeople, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/persons — a page of the specialist people list: words, filters, a worklist, sort and page, inside the viewer's population. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.listQuery,
  operation: listPeople,
});
