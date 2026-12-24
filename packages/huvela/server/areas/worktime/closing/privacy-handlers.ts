/** Access-request export of the `closing` group: the person's Time Sheets (every version) and Carried Differences. */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { worktimeCarriedDifference, worktimeTimeSheet } from './schema';

export async function exportSheets(ctx: OperationContext, personId: Id): Promise<unknown> {
  const sheets = await ctx.tx.select({
    relationshipId: worktimeTimeSheet.relationshipId,
    startsOn: worktimeTimeSheet.startsOn,
    endsOn: worktimeTimeSheet.endsOn,
    sheetVersion: worktimeTimeSheet.sheetVersion,
    state: worktimeTimeSheet.state,
    workerResponse: worktimeTimeSheet.workerResponse,
    responseAt: worktimeTimeSheet.responseAt,
    closedAt: worktimeTimeSheet.closedAt,
    statementDocumentId: worktimeTimeSheet.statementDocumentId,
    frozen: worktimeTimeSheet.frozen,
  }).from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.personId, personId)))
    .orderBy(asc(worktimeTimeSheet.startsOn), asc(worktimeTimeSheet.sheetVersion));
  const carried = await ctx.tx.select({
    originCompetence: worktimeCarriedDifference.originCompetence,
    originDay: worktimeCarriedDifference.originDay,
    quantities: worktimeCarriedDifference.quantities,
  }).from(worktimeCarriedDifference)
    .where(and(eq(worktimeCarriedDifference.organizationId, ctx.organization.id), eq(worktimeCarriedDifference.personId, personId)));
  return { sheets, carried };
}
