/**
 * Processing Registry declarations of operation group `records` of the `learning` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { playerActivity } from './player';
import { learningActivityResult, learningAttendance, learningCertificate, learningPlayerAccess, learningQuizAttempt, learningTrainingRecord } from './schema';

export const privacy = [{
  activity: 'learning.training_records', purposeKey: 'huvela.learning.privacy.training_records', dataClasses: ['development'],
  tables: [learningActivityResult, learningAttendance, learningCertificate, learningTrainingRecord], legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    const records = await ctx.tx.select().from(learningTrainingRecord).where(and(eq(learningTrainingRecord.organizationId, ctx.organization.id), eq(learningTrainingRecord.personId, personId)));
    return {
      records,
      attendance: await ctx.tx.select().from(learningAttendance).where(and(eq(learningAttendance.organizationId, ctx.organization.id), eq(learningAttendance.personId, personId))),
      results: await ctx.tx.select().from(learningActivityResult).where(and(eq(learningActivityResult.organizationId, ctx.organization.id), eq(learningActivityResult.personId, personId))),
      certificates: records.length ? await ctx.tx.select().from(learningCertificate).where(and(eq(learningCertificate.organizationId, ctx.organization.id), inArray(learningCertificate.recordId, records.map(row => row.id)))) : [],
    };
  },
}, {
  activity: playerActivity, purposeKey: 'huvela.learning_player.privacy', dataClasses: ['development'],
  tables: [learningPlayerAccess, learningQuizAttempt], legalBasis: 'legitimate_interest', retention: 'labour.records',
  // NR-1 Annex II 4.7.1 (pending specialist validation).
  // Preserve evidence until a reviewed disposal policy can anchor it to the holding's validity.
  async export(ctx, personId) {
    return {
      access: await ctx.tx.select().from(learningPlayerAccess).where(and(eq(learningPlayerAccess.organizationId, ctx.organization.id), eq(learningPlayerAccess.personId, personId))),
      attempts: await ctx.tx.select({ id: learningQuizAttempt.id, enrolmentId: learningQuizAttempt.enrolmentId, activityKey: learningQuizAttempt.activityKey,
        number: learningQuizAttempt.number, result: learningQuizAttempt.result }).from(learningQuizAttempt)
        .where(and(eq(learningQuizAttempt.organizationId, ctx.organization.id), eq(learningQuizAttempt.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
