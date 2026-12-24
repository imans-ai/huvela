import { myDependants, dependantsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/dependants — my Dependants with their Designations. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.noInput,
  operation: myDependants,
});
