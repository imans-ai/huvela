import { and, eq } from 'drizzle-orm';
import { defineQuery } from '../../../kernel/http';
import { workRestriction } from '../adaptation/schema';
import { exam } from '../exams/schema';
import { DETERMINE, mayRead, readingDay, requirePermission, tenant } from '../exams/store';
import { namedWorklist, type WorklistInput } from '../worklist';

export const determinationWorklist = defineQuery('occupational-health.determinationWorklist', async (ctx, input: WorklistInput & { view?: 'restrictions' | 'to_conclude' }) => {
  requirePermission(ctx, DETERMINE);
  const items = [];
  if (input.view === 'restrictions') {
    const day = readingDay(ctx);
    for (const row of await ctx.tx.select().from(workRestriction).where(tenant(ctx, workRestriction))) {
      if (!await mayRead(ctx, row, DETERMINE)) continue;
      items.push({ id: row.id, personId: row.personId, type: row.type, value: row.value, date: row.reviewOn ?? row.until ?? row.from,
        state: row.until && row.until <= day ? 'ended' : row.from > day ? 'future' : row.reviewOn && row.reviewOn < day ? 'review_overdue' : 'active' });
    }
  }
  else {
    for (const row of await ctx.tx.select().from(exam).where(and(tenant(ctx, exam), eq(exam.state, 'performed')))) {
      if (await mayRead(ctx, row, DETERMINE)) items.push({ id: row.id, personId: row.personId, type: row.purpose, state: row.state, date: row.performedOn, version: row.version });
    }
  }
  return namedWorklist(ctx, items, input);
});
