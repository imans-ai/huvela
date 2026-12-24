import { and, eq, inArray } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { learningSession } from '../catalogue/schema';
import { evaluateCompliance, evidenceInOrder } from '../compliance/reads';
import { learningCertification } from '../certifications/schema';
import { learningTrainingRecord } from '../records/schema';
import { relationshipFacts } from '../../../kernel/people-port';
import { closeAssignment, dateOf, org } from './assignments';
import { itemForVersion, settleSessionEnrolment } from './enrolments';
import { learningAssignment as a, learningEnrolment as e } from './schema';

export async function reconcileDeliveryEvidence(ctx: CommandContext, relationshipId?: Id) {
  const rows = await ctx.tx.select().from(e).where(and(org(ctx, e), inArray(e.state, ['enrolled', 'in_progress', 'waitlisted']),
    relationshipId ? eq(e.relationshipId, relationshipId) : undefined)).orderBy(e.id).for('update');
  const on = dateOf(ctx);
  for (const row of rows) {
    if (!row.sessionId) continue;
    const [session] = await ctx.tx.select().from(learningSession).where(and(org(ctx, learningSession), eq(learningSession.id, row.sessionId)));
    if (!session) continue;
    if (session.state === 'cancelled') await settleSessionEnrolment(ctx, row, 'cancelled');
    if (session.state !== 'sealed') continue;
    const record = await latestRecord(ctx, row.relationshipId, row.itemVersionId, row.sessionId);
    await settleSessionEnrolment(ctx, row, row.state === 'waitlisted' ? 'cancelled' : !record ? 'no_show' : record.snapshot.outcome === 'completed' ? 'completed' : 'failed');
  }
  const assignments = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.state, 'open'), relationshipId ? eq(a.relationshipId, relationshipId) : undefined)).orderBy(a.id).for('update');
  for (const row of assignments) {
    const [fact] = await relationshipFacts(ctx, { relationshipIds: [row.relationshipId], on });
    if (fact?.end && fact.end < on) {
      await closeAssignment(ctx, row, 'withdrawn');
      continue;
    }
    if (row.targetKind === 'item') {
      const records = await ctx.tx.select().from(learningTrainingRecord).where(and(org(ctx, learningTrainingRecord), eq(learningTrainingRecord.relationshipId, row.relationshipId)));
      const superseded = new Set(records.map(record => record.supersedesId));
      for (const record of records) {
        if (superseded.has(record.id) || !record.itemVersionId || record.snapshot.outcome === 'failed' || record.completedOn < row.assignedOn) continue;
        if (await itemForVersion(ctx, record.itemVersionId) !== row.targetId) continue;
        await closeAssignment(ctx, row, 'fulfilled');
        break;
      }
    }
    if (row.targetKind === 'certification' && fact) {
      const [certification] = await ctx.tx.select().from(learningCertification).where(and(org(ctx, learningCertification), eq(learningCertification.id, row.targetId)));
      if (!certification) continue;
      const [result] = await evaluateCompliance(ctx, [fact], on, [certification.code]);
      if (result && evidenceInOrder(result.status)) await closeAssignment(ctx, row, 'fulfilled');
    }
  }
}

async function latestRecord(ctx: CommandContext, relationshipId: Id, itemVersionId: Id, sessionId: Id) {
  const t = learningTrainingRecord;
  const rows = await ctx.tx.select().from(t).where(and(org(ctx, t), eq(t.relationshipId, relationshipId), eq(t.itemVersionId, itemVersionId), eq(t.sessionId, sessionId)));
  const superseded = new Set(rows.map(record => record.supersedesId));
  return rows.find(record => !superseded.has(record.id));
}
