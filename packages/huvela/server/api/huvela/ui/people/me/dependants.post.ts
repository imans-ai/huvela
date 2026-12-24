import { proposeDependant, dependantsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/dependants — proposes one of my Dependants, or sends a returned proposal again with `id` (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: dependantsInputs.proposeDependantInput,
  operation: proposeDependant,
});
