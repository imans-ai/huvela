import { z } from 'zod';
import { payElementDetail } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

/** GET /api/huvela/ui/pay/elements/[elementId] — one Pay Element with every classification version. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: z.object({ elementId: Id.schema }).transform(({ elementId }) => ({ id: elementId })),
  operation: payElementDetail,
});
