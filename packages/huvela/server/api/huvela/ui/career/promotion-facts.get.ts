import { promotionFacts, promotionPolicy } from '../../../../areas/career';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { z } from 'zod';

const input = z.object({ relationshipId: Id.schema.optional(), targetJobId: Id.schema.optional(), date: LocalDate.schema.optional() });

export default defineHuvelaRoute({
  permission: 'huvela.career.promotions_nominate',
  input,
  operation: defineQuery('career.promotionFactsForPicker', async (ctx, { relationshipId, targetJobId, date }: z.infer<typeof input>) =>
    !relationshipId || !targetJobId || !date || (await promotionPolicy(ctx, {})).enabled ? [] : promotionFacts(ctx, { relationshipId, targetJobId, date })),
});
