/** Access-request export of the `treatment` group: the person's requests and their content, Declared Time and Contests. */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  worktimeContest, worktimeDeclaredTime, worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest,
} from './schema';

export async function exportTreatment(ctx: OperationContext, personId: Id): Promise<unknown> {
  const org = ctx.organization.id;
  const requests = await ctx.tx.select().from(worktimeTreatmentRequest)
    .where(and(eq(worktimeTreatmentRequest.organizationId, org), eq(worktimeTreatmentRequest.personId, personId)))
    .orderBy(asc(worktimeTreatmentRequest.operationalDay));
  const ids = requests.map(row => row.id);
  const operations = ids.length === 0
    ? []
    : await ctx.tx.select().from(worktimeTreatmentOperation).where(and(eq(worktimeTreatmentOperation.organizationId, org), inArray(worktimeTreatmentOperation.requestId, ids)));
  const justifications = await ctx.tx.select().from(worktimeJustification)
    .where(and(eq(worktimeJustification.organizationId, org), eq(worktimeJustification.personId, personId)));
  const declared = await ctx.tx.select().from(worktimeDeclaredTime)
    .where(and(eq(worktimeDeclaredTime.organizationId, org), eq(worktimeDeclaredTime.personId, personId)));
  const contests = await ctx.tx.select().from(worktimeContest)
    .where(and(eq(worktimeContest.organizationId, org), eq(worktimeContest.personId, personId)));
  return {
    requests: requests.map(row => ({
      id: row.id,
      operationalDay: row.operationalDay,
      state: row.state,
      origin: row.origin,
      reason: row.reason,
      decisionComment: row.decisionComment,
      appliedAt: row.appliedAt,
      operations: operations.filter(operation => operation.requestId === row.id).map(operation => ({
        kind: operation.kind,
        targetJournalId: operation.targetJournalId,
        instant: operation.instant,
        timeZone: operation.timeZone,
        direction: operation.direction,
        reasonCode: operation.reasonCode,
        note: operation.note,
      })),
    })),
    justifications: justifications.map(row => ({ operationalDay: row.operationalDay, deviation: row.deviation, reasonCode: row.reasonCode, disposition: row.disposition, note: row.note })),
    declared: declared.map(row => ({ operationalDay: row.operationalDay, startsAt: row.startsAt, endsAt: row.endsAt, reasonCode: row.reasonCode, state: row.state, note: row.note })),
    contests: contests.map(row => ({ target: row.target, operationalDay: row.operationalDay, text: row.text, state: row.state, answer: row.answer, answeredAt: row.answeredAt })),
  };
}
