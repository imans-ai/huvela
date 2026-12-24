/** Access-request export of the files group: the Person's enrolments on external Recorders and the imported marks attributed to them. */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeclockJournal } from '../journal/schema';
import { timeclockPunchAttribution, timeclockRecorderEnrolment } from './schema';

export async function exportAttributions(ctx: OperationContext, personId: Id): Promise<unknown> {
  const enrolments = await ctx.tx.select({
    recorderId: timeclockRecorderEnrolment.recorderId,
    workerScheme: timeclockRecorderEnrolment.workerScheme,
    workerValue: timeclockRecorderEnrolment.workerValue,
    relationshipId: timeclockRecorderEnrolment.relationshipId,
    fromDate: timeclockRecorderEnrolment.fromDate,
    decidedAt: timeclockRecorderEnrolment.decidedAt,
  }).from(timeclockRecorderEnrolment)
    .where(and(eq(timeclockRecorderEnrolment.organizationId, ctx.organization.id), eq(timeclockRecorderEnrolment.personId, personId)))
    .orderBy(asc(timeclockRecorderEnrolment.decidedAt));
  const attributions = await ctx.tx.select({
    recorderId: timeclockPunchAttribution.recorderId,
    relationshipId: timeclockPunchAttribution.relationshipId,
    sequence: timeclockJournal.sequence,
    punchedAt: timeclockJournal.punchedAt,
    localDate: timeclockPunchAttribution.localDate,
    localTime: timeclockPunchAttribution.localTime,
    timeZone: timeclockPunchAttribution.timeZone,
    hash: timeclockJournal.hash,
    attributedAt: timeclockPunchAttribution.attributedAt,
  }).from(timeclockPunchAttribution)
    .innerJoin(timeclockJournal, and(eq(timeclockJournal.organizationId, timeclockPunchAttribution.organizationId), eq(timeclockJournal.id, timeclockPunchAttribution.journalId)))
    .where(and(eq(timeclockPunchAttribution.organizationId, ctx.organization.id), eq(timeclockPunchAttribution.personId, personId)))
    .orderBy(asc(timeclockJournal.punchedAt), asc(timeclockPunchAttribution.attributedAt));
  return { enrolments, attributedPunches: attributions };
}
