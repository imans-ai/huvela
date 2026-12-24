import { findPersonByIdentifier, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/lookup — the Person holding exactly this identifier, logged as a sensitive read (a POST so that the value stays out of URLs). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.lookupInput,
  operation: findPersonByIdentifier,
});
