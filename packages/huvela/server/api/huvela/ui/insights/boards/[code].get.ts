import { z } from 'zod';
import { board } from '../../../../../areas/insights';
import { defineHuvelaRoute, defineQuery } from '../../../../../kernel/http';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.insights.view',
  input: z.object({ code: z.string().min(1), on: LocalDate.schema.optional() }).strict(),
  operation: defineQuery('insights.boardPage', async (ctx, input: { code: string; on?: LocalDate }) => board(ctx, input.code, input.on)),
});
