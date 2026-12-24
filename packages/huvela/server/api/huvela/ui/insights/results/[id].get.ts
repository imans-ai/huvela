import { z } from 'zod';
import { openResult } from '../../../../../kernel/analytics';
import { defineHuvelaRoute, defineQuery } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.insights.view', input: z.object({ id: Id.schema }).strict(),
  operation: defineQuery('insights.openResult', (ctx, { id }: { id: Id }) => openResult(ctx, id)),
});
