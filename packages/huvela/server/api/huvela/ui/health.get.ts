import { z } from 'zod';
import { ANY_SESSION, defineHuvelaRoute, health } from '../../../kernel/http';

/**
 * GET /api/huvela/ui/health — any signed-in session: proves a Host mounted the layer, the
 * database answers and the Organization comes from the Host session, as it does on every route.
 */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: z.object({}),
  operation: health,
});
