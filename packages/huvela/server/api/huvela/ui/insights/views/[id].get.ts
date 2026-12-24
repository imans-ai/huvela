import { z } from 'zod';
import { EXPLORE, view } from '../../../../../areas/insights';
import { defineHuvelaRoute, defineQuery } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: EXPLORE,
  input: z.object({ id: Id.schema }).strict(),
  operation: defineQuery('insights.viewPage', (ctx, { id }: { id: Id }) => view(ctx, id)),
});
