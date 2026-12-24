import { z } from 'zod';
import { alertRule } from '../../../../../areas/insights';
import { defineHuvelaRoute, defineQuery } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.insights.view', input: z.object({ id: Id.schema }).strict(),
  operation: defineQuery('insights.alertPage', (ctx, { id }: { id: Id }) => alertRule(ctx, id)),
});
