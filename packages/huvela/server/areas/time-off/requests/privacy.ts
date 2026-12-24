/**
 * Processing Registry declarations of operation group `requests` of the `time-off` area:
 *
 * - `time-off.requests`: Time Off Requests and their periods; classes `time`, `health_occupational`
 *   (the type, which a notice of sickness reveals) and `directory` (who asked on someone's behalf).
 *   Default basis: the contract; kept with the personnel record (the pack's labour records rule).
 *   The log's shorter default for rejected and withdrawn requests (two years after resolution)
 *   needs a retention code of its own, which no pack lists yet: until one exists they follow the
 *   same rule.
 *
 * The export handler returns a Person's requests with their periods; the erase handler deletes one
 * Legal Entity's requests of the Person (periods go with them).
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { timeOffRequest, timeOffRequestPeriod } from './schema';

async function exportRequests(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(timeOffRequest)
    .where(and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.personId, personId)));
  const periods = rows.length === 0
    ? []
    : await ctx.tx.select().from(timeOffRequestPeriod)
        .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, rows.map(row => row.id))));
  return rows.map(row => ({ ...row, periods: periods.filter(period => period.requestId === row.id) }));
}

async function eraseRequests(ctx: OperationContext, personId: Id, scope: ErasureScope) {
  const rows = await ctx.tx.select({ id: timeOffRequest.id }).from(timeOffRequest)
    .where(and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.personId, personId), eq(timeOffRequest.legalEntityId, scope.legalEntityId)));
  if (rows.length === 0) return;
  const ids = rows.map(row => row.id);
  await ctx.tx.delete(timeOffRequestPeriod).where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, ids)));
  await ctx.tx.delete(timeOffRequest).where(and(eq(timeOffRequest.organizationId, ctx.organization.id), inArray(timeOffRequest.id, ids)));
}

export const privacy = [
  {
    activity: 'time-off.requests',
    purposeKey: 'huvela.time_off_requests.privacy.requests',
    dataClasses: ['time', 'health_occupational', 'directory'],
    tables: [timeOffRequest, timeOffRequestPeriod],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportRequests,
    erase: eraseRequests,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
