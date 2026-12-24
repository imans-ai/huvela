import { findDuplicateCandidates, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/duplicates — duplicate candidates of a draft Person, with comparison fields only (a POST so that names stay out of URLs). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.duplicatesDraftInput,
  operation: findDuplicateCandidates,
});
