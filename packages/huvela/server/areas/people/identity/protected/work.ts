/**
 * The group's due work (ADR 0012). The scheduler names kinds without underscores, so the log's
 * `people.quota_eligibility_expiring` is `people.quotaEligibilityExpiring`.
 *
 * Due the lead time (30 days) before an eligibility's last valid day; when it runs and the same
 * eligibility is still current and eligible with the same end, the fact is recorded. The same
 * condition is computed at read time (`quotaExpiring`), so a stalled tick still shows it. The
 * handler re-reads state and is idempotent.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../../kernel/time';
import { QUOTA_EXPIRY_LEAD_DAYS } from './domain/protected';
import { quotaEligibilityKind } from './kinds';
import { type QuotaStatus, peopleQuotaEligibility } from './schema';

export const quotaEligibilityExpiringWork = defineWorkKind('people.quotaEligibilityExpiring', z.object({ quotaEligibilityId: Id.schema, validUntil: LocalDate.schema }));

const expiryKey = (id: Id) => `quota-eligibility-expiring:${id}`;

/** Schedules the expiry notice of an eligible determination with an end; otherwise cancels it. */
export async function watchQuotaExpiry(ctx: CommandContext, row: { id: Id; status: QuotaStatus; validUntil: LocalDate | null }): Promise<void> {
  if (row.status !== 'eligible' || row.validUntil === null) {
    await cancel(ctx, quotaEligibilityExpiringWork, { key: expiryKey(row.id) });
    return;
  }
  await schedule(ctx, quotaEligibilityExpiringWork, {
    subject: { kind: quotaEligibilityKind, id: row.id },
    key: expiryKey(row.id),
    due: { date: LocalDate.addDays(row.validUntil, -QUOTA_EXPIRY_LEAD_DAYS), timeZone: TimeZone.utc },
    payload: { quotaEligibilityId: row.id, validUntil: row.validUntil },
  });
}

export async function onQuotaExpiring(ctx: CommandContext, work: DueWork<{ quotaEligibilityId: Id; validUntil: LocalDate }>): Promise<void> {
  const [row] = await ctx.tx.select().from(peopleQuotaEligibility)
    .where(and(eq(peopleQuotaEligibility.organizationId, ctx.organization.id), eq(peopleQuotaEligibility.id, work.payload.quotaEligibilityId)));
  if (!row || row.supersededAt !== null || row.status !== 'eligible' || row.validUntil !== work.payload.validUntil) return;
  await recordAuditEvent(ctx, {
    action: 'people.quota_eligibility.expiring',
    subject: { kind: quotaEligibilityKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
  });
}
