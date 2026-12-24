/**
 * Opens of clinical data by non-clinical holders (ADR 0152): every read that returns
 * `health_clinical` under the Grant of a holder whose profile is not a clinician's
 * (`CLINICAL_PROFILES`), a Designated Reviewer above all, is counted here as well as written to the
 * access log, and the privacy officer reads how many files were opened, by whom, per period.
 *
 * Reads under the self rule (a person reading their own certificate) are not counted: they are not
 * an open by a holder.
 */
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { Instant, LocalDate, TimeZone } from '../time';
import { refuse } from './errors';
import { accessToday } from './kinds';
import { seenUserNames } from './links';
import { requireView } from './profiles';
import { type CLINICAL_OPEN_ACCESS, accessClinicalOpen } from './schema';

type OpenAccess = (typeof CLINICAL_OPEN_ACCESS)[number];

/** Records one read under a non-clinical holder's Grant that returned `health_clinical`. Called by the access projection only. */
export async function recordClinicalOpen(ctx: OperationContext, input: { grantId: Id; hostUserId: string; access: OpenAccess; subjectCount: number }): Promise<void> {
  await ctx.tx.insert(accessClinicalOpen).values({
    organizationId: ctx.organization.id,
    grantId: input.grantId,
    hostUserId: input.hostUserId,
    occurredAt: ctx.clock.now(),
    access: input.access,
    entryPoint: ctx.operation,
    subjectCount: input.subjectCount,
  });
}

export interface ClinicalOpensHolder {
  readonly userId: string;
  readonly userName: string | null;
  readonly grantId: Id;
  /** Reads that returned clinical data under this Grant. */
  readonly opens: number;
  /** Records (files) those reads returned. */
  readonly files: number;
}

export interface ClinicalOpens {
  /** The first and last day counted (UTC days). */
  readonly from: LocalDate;
  readonly until: LocalDate;
  readonly opens: number;
  readonly files: number;
  /** One line per holder and Grant, most opens first. */
  readonly holders: readonly ClinicalOpensHolder[];
}

/**
 * How many times, in a period (default: the current month to today), `health_clinical` was opened by
 * holders without a clinical profile, and by whom. For the privacy officer, under `huvela.access.view`.
 */
export const clinicalOpens = defineQuery('access.clinicalOpens', async (ctx, input: { from?: LocalDate | null; until?: LocalDate | null }): Promise<ClinicalOpens> => {
  requireView(ctx);
  const today = accessToday(ctx);
  const { year, month } = LocalDate.parts(today);
  const from = input.from ?? LocalDate.of(year, month, 1);
  const until = input.until ?? today;
  if (until < from) throw refuse('invalid_input', 'until_before_from', ['until']);
  const rows = await ctx.tx.select({
    userId: accessClinicalOpen.hostUserId,
    grantId: accessClinicalOpen.grantId,
    opens: sql<number>`count(*)::int`,
    files: sql<number>`coalesce(sum(${accessClinicalOpen.subjectCount}), 0)::int`,
  })
    .from(accessClinicalOpen)
    .where(and(
      eq(accessClinicalOpen.organizationId, ctx.organization.id),
      gte(accessClinicalOpen.occurredAt, Instant.startOfDay(from, TimeZone.utc)),
      lt(accessClinicalOpen.occurredAt, Instant.startOfDay(LocalDate.addDays(until, 1), TimeZone.utc)),
    ))
    .groupBy(accessClinicalOpen.hostUserId, accessClinicalOpen.grantId)
    .orderBy(asc(accessClinicalOpen.hostUserId), asc(accessClinicalOpen.grantId));
  const names = await seenUserNames(ctx, rows.map(row => row.userId));
  const holders = rows
    .map(row => ({ userId: row.userId, userName: names.get(row.userId) ?? null, grantId: row.grantId, opens: row.opens, files: row.files }))
    .sort((a, b) => b.opens - a.opens);
  return {
    from,
    until,
    opens: holders.reduce((total, holder) => total + holder.opens, 0),
    files: holders.reduce((total, holder) => total + holder.files, 0),
    holders,
  };
});
