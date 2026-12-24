import { personalData, personalDataInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/personal-data — a Person's personal data as the viewer may see it. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personalDataInputs.personQuery,
  operation: personalData,
});
