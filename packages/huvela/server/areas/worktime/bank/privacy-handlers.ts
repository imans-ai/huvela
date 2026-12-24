/** Access-request export of the `bank` group: the person's lots, entries, reservations and manual requests. */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { worktimeHourBankEntry, worktimeHourBankLot, worktimeHourBankManualRequest, worktimeHourBankReservation } from './schema';

export async function exportBank(ctx: OperationContext, personId: Id): Promise<unknown> {
  const org = ctx.organization.id;
  const lots = await ctx.tx.select({
    relationshipId: worktimeHourBankLot.relationshipId,
    earnedOn: worktimeHourBankLot.earnedOn,
    expiresOn: worktimeHourBankLot.expiresOn,
    workedSeconds: worktimeHourBankLot.workedSeconds,
    creditedSeconds: worktimeHourBankLot.creditedSeconds,
    premiumRate: worktimeHourBankLot.premiumRate,
    source: worktimeHourBankLot.source,
  }).from(worktimeHourBankLot)
    .where(and(eq(worktimeHourBankLot.organizationId, org), eq(worktimeHourBankLot.personId, personId)))
    .orderBy(asc(worktimeHourBankLot.earnedOn));
  const entries = await ctx.tx.select({
    relationshipId: worktimeHourBankEntry.relationshipId,
    kind: worktimeHourBankEntry.kind,
    direction: worktimeHourBankEntry.direction,
    seconds: worktimeHourBankEntry.seconds,
    postedOn: worktimeHourBankEntry.postedOn,
    note: worktimeHourBankEntry.note,
  }).from(worktimeHourBankEntry)
    .where(and(eq(worktimeHourBankEntry.organizationId, org), eq(worktimeHourBankEntry.personId, personId)))
    .orderBy(asc(worktimeHourBankEntry.postedAt));
  const reservations = await ctx.tx.select().from(worktimeHourBankReservation)
    .where(and(eq(worktimeHourBankReservation.organizationId, org), eq(worktimeHourBankReservation.personId, personId)));
  const manual = await ctx.tx.select({ kind: worktimeHourBankManualRequest.kind, seconds: worktimeHourBankManualRequest.seconds, reason: worktimeHourBankManualRequest.reason, state: worktimeHourBankManualRequest.state })
    .from(worktimeHourBankManualRequest)
    .where(and(eq(worktimeHourBankManualRequest.organizationId, org), eq(worktimeHourBankManualRequest.personId, personId)));
  return {
    lots,
    entries,
    reservations: reservations.map(row => ({ startsOn: row.startsOn, endsOn: row.endsOn, seconds: row.seconds, state: row.state })),
    manual,
  };
}
