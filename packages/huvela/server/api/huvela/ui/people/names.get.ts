import { personNames, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/names — display names of Persons for one purpose other than `legal` (chips, lists). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: personsInputs.namesQuery,
  operation: personNames,
  noStore: true,
});
