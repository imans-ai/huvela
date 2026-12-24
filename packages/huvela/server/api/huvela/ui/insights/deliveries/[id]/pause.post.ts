import { z } from 'zod';
import { EXPLORE, pauseDelivery } from '../../../../../../areas/insights';
import { defineHuvelaRoute, defineCommand } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: EXPLORE, input: z.object({ id: Id.schema }).strict(),
  operation: defineCommand('insights.pauseDeliveryPage', (ctx, { id }: { id: Id }) => pauseDelivery(ctx, id)),
});
