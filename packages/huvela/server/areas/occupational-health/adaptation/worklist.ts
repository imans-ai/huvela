import { defineQuery } from '../../../kernel/http';
import { DETERMINE, mayRead, requirePermission, tenant } from '../exams/store';
import { namedWorklist, type WorklistInput } from '../worklist';
import { MANAGE_ADAPTATION } from './operations';
import { adaptationPlan, adaptationReview } from './schema';

export const adaptationWorklist = defineQuery('occupational-health.adaptationWorklist', async (ctx, input: WorklistInput & { view?: 'plans' | 'requests' | 'follow_up' }) => {
  requirePermission(ctx, MANAGE_ADAPTATION);
  const items = [];
  if (input.view === 'requests') {
    for (const row of await ctx.tx.select().from(adaptationReview).where(tenant(ctx, adaptationReview))) {
      if (!await mayRead(ctx, row, MANAGE_ADAPTATION)) continue;
      const restrictionReview = !!row.restrictionId;
      items.push({ id: row.id, personId: row.personId, type: 'review', state: row.answer ? 'answered' : 'unanswered', date: row.requestedOn,
        version: row.version, statement: row.statement, answer: row.answer, restrictionReview,
        canAnswer: !row.answer && (!restrictionReview || await mayRead(ctx, row, DETERMINE)) });
    }
  }
  else {
    for (const row of await ctx.tx.select().from(adaptationPlan).where(tenant(ctx, adaptationPlan))) {
      if (input.view === 'follow_up' && (!row.followUpOn || row.state === 'closed')) continue;
      if (!await mayRead(ctx, row, MANAGE_ADAPTATION)) continue;
      items.push({ id: row.id, personId: row.personId, type: row.origin, state: row.state, date: row.followUpOn ?? row.from,
        version: row.version, statement: row.workerStatement, canAdvance: row.state === 'open' || row.state === 'agreed' });
    }
  }
  return namedWorklist(ctx, items, input);
});
