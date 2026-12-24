/** Access-request export of the journal group: the person's punches with their receipts' facts and hashes. */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeclockJournal } from './schema';

export async function exportPunches(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select({
    recorderId: timeclockJournal.recorderId,
    sequence: timeclockJournal.sequence,
    relationshipId: timeclockJournal.relationshipId,
    punchedAt: timeclockJournal.punchedAt,
    recordedAt: timeclockJournal.recordedAt,
    localDate: timeclockJournal.localDate,
    localTime: timeclockJournal.localTime,
    timeZone: timeclockJournal.timeZone,
    collector: timeclockJournal.collector,
    transport: timeclockJournal.transport,
    annotations: timeclockJournal.annotations,
    hash: timeclockJournal.hash,
    prevHash: timeclockJournal.prevHash,
  }).from(timeclockJournal)
    .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.personId, personId), eq(timeclockJournal.kind, 'punch')))
    .orderBy(asc(timeclockJournal.punchedAt));
  return { punches: rows };
}
