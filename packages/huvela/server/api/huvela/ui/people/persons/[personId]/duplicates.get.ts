import { findDuplicateCandidates, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/duplicates — duplicate candidates of a Person, with comparison fields only. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.duplicatesQuery,
  operation: findDuplicateCandidates,
});
