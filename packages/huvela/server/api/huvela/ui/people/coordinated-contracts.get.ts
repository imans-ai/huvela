import { z } from 'zod';
import { coordinatedContracts } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/coordinated-contracts — the contracts the viewer coordinates today, with their employment basics. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({}),
  operation: coordinatedContracts,
});
