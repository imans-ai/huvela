import { completenessInputs, completenessOf } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/completeness — the completeness findings of the Person's relationships for a purpose (default `confirmation`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: completenessInputs.personQuery,
  operation: completenessOf,
});
