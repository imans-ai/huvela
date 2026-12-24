import { pickPersons, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/picker — Persons whose names match the typed words, inside the viewer's population. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.pickerQuery,
  operation: pickPersons,
});
