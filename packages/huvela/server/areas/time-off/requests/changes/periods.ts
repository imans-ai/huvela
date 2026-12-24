/**
 * Checking the periods of an amendment: their shape and quantity in the type's unit, as a
 * request's, and no collision with the relationship's absences or other open requests, except the
 * absences of the request being amended (they go when the amendment is approved). The refusals are
 * the requests group's own, with its copy.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { type TypeFacts, away } from '../../entitlements/absence-core';
import { Quantity } from '../../entitlements/domain/quantity';
import { type Period, periodProblems, periodsOverlap } from '../../entitlements/domain/units';
import type { RelationshipAnchors } from '../../entitlements/lots';
import { quantityOf } from '../../entitlements/units';
import { type CheckedPeriods, type PeriodInput, firstDay, lastDay, periodOf } from '../common';
import { refuse } from '../errors';
import { timeOffRequest, timeOffRequestPeriod } from '../schema';

/** The amended periods, counted and checked against everything but the original's own absences and requests. */
export async function checkAmendedPeriods(ctx: OperationContext, input: {
  readonly relationship: RelationshipAnchors;
  readonly type: TypeFacts;
  readonly periods: readonly PeriodInput[];
  readonly exceptAbsenceIds: readonly Id[];
  readonly exceptRequestIds: readonly Id[];
}): Promise<CheckedPeriods> {
  if (input.periods.length === 0) throw refuse('invalid_input', 'periods_required', ['periods']);
  if (input.periods.length > 10) throw refuse('invalid_input', 'too_many_periods', ['periods']);
  const periods: Period[] = [...input.periods]
    .sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn))
    .map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime ?? null, endTime: period.endTime ?? null }));
  periods.forEach((period, index) => {
    const problem = periodProblems(period, { partialAllowed: input.type.partialDays })[0];
    if (problem) throw refuse('invalid_input', problem, ['periods', String(index)]);
    const previous = periods[index - 1];
    if (previous && periodsOverlap(previous, period)) throw refuse('invalid_input', 'periods_overlap', ['periods', String(index)]);
  });
  const first = firstDay(periods);
  const last = lastDay(periods);
  if (LocalDate.compare(first, input.relationship.start) < 0 || (input.relationship.end && LocalDate.compare(last, input.relationship.end) > 0)) {
    throw refuse('invalid_input', 'outside_relationship', ['periods']);
  }

  const counted: (Period & { quantity: Quantity })[] = [];
  let assumed = false;
  for (const period of periods) {
    const count = await quantityOf(ctx, { relationshipId: input.relationship.id, unit: input.type.unit, periods: [period] });
    if (count.state === 'unknown') throw refuse('domain_rule_violated', 'quantity_unknown', ['periods'], { date: count.missing[0] ?? first });
    assumed = assumed || count.assumed;
    counted.push({ ...period, quantity: count.quantity });
  }
  const quantity = Quantity.sum(counted.map(period => period.quantity));
  if (!Quantity.isPositive(quantity)) throw refuse('invalid_input', 'nothing_to_take', ['periods']);

  const except = new Set<Id>(input.exceptAbsenceIds);
  const entries = (await away(ctx, { relationshipIds: [input.relationship.id], from: first, to: last })).get(input.relationship.id) ?? [];
  for (const entry of entries) {
    if (except.has(entry.absenceId)) continue;
    const other: Period = { startsOn: entry.from, endsOn: entry.to, dayPart: entry.coverage === 'full_day' ? 'full' : entry.dayPart, startTime: entry.startTime, endTime: entry.endTime };
    if (periods.some(period => periodsOverlap(period, other))) throw refuse('domain_rule_violated', 'overlaps_absence', ['periods'], { from: entry.from, to: entry.to });
  }
  const open = await ctx.tx.select({ id: timeOffRequest.id }).from(timeOffRequest)
    .where(and(
      eq(timeOffRequest.organizationId, ctx.organization.id),
      eq(timeOffRequest.relationshipId, input.relationship.id),
      inArray(timeOffRequest.state, ['pending', 'returned']),
      ...input.exceptRequestIds.map(id => ne(timeOffRequest.id, id)),
    ));
  if (open.length > 0) {
    const others = await ctx.tx.select().from(timeOffRequestPeriod)
      .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, open.map(row => row.id))));
    for (const row of others) {
      if (periods.some(period => periodsOverlap(period, periodOf(row)))) throw refuse('domain_rule_violated', 'overlaps_request', ['periods'], { from: row.startsOn, to: row.endsOn });
    }
  }
  return { type: input.type, periods: counted, quantity, assumed };
}
