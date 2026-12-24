/**
 * The `pay` area's projection for payroll's Input Source (the `pay` entry point's
 * `payrollInputs`): the relationships of a Legal Entity whose base pay names a Pay Schedule at some
 * point of a window, each with its dated base pay segments on that schedule (day counts, never a
 * prorated amount) and the readings a Period Lock pins, and the other pay facts of the window:
 *
 * - `recurring`: the Recurring Pay Elements with their dated, valued segments (a deduction only on
 *   the days its Deduction Authorisation covers, with the reason when it stops) and their readings;
 * - `destination`: the Payment Destination on the window's last day (the processor pays it; Huvela
 *   generates no bank file);
 * - `taxProfile` on the last day, the `declarations` of the period (its first day), and the
 *   `taxAllocation` on the last day.
 *
 * Like the other stable reads it runs no access projection: payroll decides access for its own
 * subject, the run.
 */
import { and, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { TimelineReading } from '../../../kernel/timeline';
import type { BasePayFact } from '../base/fact-group';
import { type BasePaySegment, basePay, basePaySegments } from '../base/reads';
import { payBase, paySubject } from '../base/schema';
import { type PaymentDestination, paymentDestination } from '../accounts/accounts';
import { type TaxAllocationFor, taxAllocationFor } from '../employer/employer';
import { type DeclarationReading, type TaxProfileReading, declarations, taxProfile } from '../tax/tax';
import { type RecurringLine, linesOf } from './lines';

export interface PayrollInput {
  readonly relationshipId: Id;
  readonly personId: Id;
  /** The segments on the schedule inside the window, by date. */
  readonly segments: readonly BasePaySegment[];
  /** The reading of each segment's row, for the lock. */
  readonly readings: readonly TimelineReading<BasePayFact>[];
  readonly recurring: readonly RecurringLine[];
  readonly destination: PaymentDestination | null;
  readonly taxProfile: TaxProfileReading | null;
  readonly declarations: readonly DeclarationReading[];
  readonly taxAllocation: TaxAllocationFor | null;
}

/** Base pay on a Pay Schedule over a window (both days included) with the other pay facts, by relationship id. */
export const payrollInputs = defineQuery('pay.payrollInputs', async (ctx, input: { legalEntityId: Id; payScheduleId: Id; from: LocalDate; to: LocalDate }): Promise<readonly PayrollInput[]> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const rows = await ctx.tx.selectDistinct({ relationshipId: paySubject.relationshipId, personId: paySubject.personId })
    .from(payBase)
    .innerJoin(paySubject, and(eq(paySubject.organizationId, payBase.organizationId), eq(paySubject.relationshipId, payBase.subjectId)))
    .where(and(
      eq(payBase.organizationId, ctx.organization.id),
      eq(paySubject.legalEntityId, input.legalEntityId),
      eq(payBase.payScheduleId, input.payScheduleId),
      isNull(payBase.supersededAt),
      lte(payBase.validFrom, to),
      or(isNull(payBase.validTo), gte(payBase.validTo, LocalDate.addDays(from, 1))),
    ));
  const ids = rows.map(row => row.relationshipId);
  const segments = await basePaySegments(ctx, { relationshipIds: ids, from, to });
  const lines = await linesOf(ctx, { relationshipIds: ids, from, to });
  const destinations = await paymentDestination(ctx, { relationshipIds: ids, date: to });
  const profiles = await taxProfile(ctx, { relationshipIds: ids, date: to });
  const declared = await declarations(ctx, { relationshipIds: ids, periodStart: from });
  const allocations = await taxAllocationFor(ctx, { relationshipIds: ids, date: to });
  const out: PayrollInput[] = [];
  for (const row of [...rows].sort((a, b) => a.relationshipId.localeCompare(b.relationshipId))) {
    const mine = (segments.get(row.relationshipId) ?? []).filter(segment => segment.payScheduleId === input.payScheduleId);
    if (mine.length === 0) continue;
    const readings: TimelineReading<BasePayFact>[] = [];
    for (const segment of mine) readings.push(await basePay(ctx, { relationshipId: row.relationshipId, date: segment.from }));
    out.push({
      relationshipId: row.relationshipId,
      personId: row.personId,
      segments: mine,
      readings,
      recurring: lines.get(row.relationshipId) ?? [],
      destination: destinations.get(row.relationshipId) ?? null,
      taxProfile: profiles.get(row.relationshipId) ?? null,
      declarations: declared.get(row.relationshipId) ?? [],
      taxAllocation: allocations.get(row.relationshipId) ?? null,
    });
  }
  return out;
});
