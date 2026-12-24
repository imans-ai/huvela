import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { homeCards } from '../../../../kernel/nav';

/** GET /api/huvela/ui/nav/home — the Home cards the viewer gets, with their data. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({}),
  operation: homeCards,
});
