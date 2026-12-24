import { and, eq, lt, ne } from 'drizzle-orm';
import { exemptFromAudit, recordAuditEvent, underDisposal } from '../audit';
import { defineCommand } from '../http';
import { newId } from '../ids';
import { Instant, LocalDate, TimeZone } from '../time';
import { analyticsResultKind } from './results';
import { analyticsQueryLog, analyticsResult } from './schema';

const UTC = TimeZone.parse('UTC');

/** The default Organization policy. Baselines have no automatic expiry. */
export const expireAnalytics = defineCommand('analytics.expire', async (ctx, _input: undefined) => {
  const now = Instant.inZone(ctx.clock.now(), UTC);
  const cutoff = (months: number) => Instant.fromLocal(LocalDate.addMonths(now.date, -months), now.time, UTC);
  const logs = and(eq(analyticsQueryLog.organizationId, ctx.organization.id), lt(analyticsQueryLog.occurredAt, cutoff(12)));
  const results = and(eq(analyticsResult.organizationId, ctx.organization.id), ne(analyticsResult.kind, 'baseline'), lt(analyticsResult.calculatedAt, cutoff(24)));
  const removed = await underDisposal(ctx, async (tx) => {
    const deletedLogs = await tx.delete(analyticsQueryLog).where(logs).returning({ id: analyticsQueryLog.id });
    const deletedResults = await tx.delete(analyticsResult).where(results).returning({ id: analyticsResult.id });
    return deletedLogs.length + deletedResults.length;
  });
  if (removed === 0) exemptFromAudit(ctx, { reason: 'no analytics records expired' });
  else await recordAuditEvent(ctx, { action: 'analytics.retention.expired', subject: { kind: analyticsResultKind, id: newId() } });
});
