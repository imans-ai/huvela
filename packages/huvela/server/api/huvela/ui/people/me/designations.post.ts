import { proposeDesignation, dependantsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/designations — proposes a Designation for one of my Dependants (send `If-Match` with `id`); may return the exclusive-purpose warning. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.designateInput,
  operation: proposeDesignation,
});
