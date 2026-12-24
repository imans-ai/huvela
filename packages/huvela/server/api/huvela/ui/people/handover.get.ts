import { handoverOptions, relationshipsInputs } from '../../../../areas/people';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/handover — whether `journeys` takes over the new-person page and the termination step. */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: relationshipsInputs.handoverQuery,
  operation: handoverOptions,
});
