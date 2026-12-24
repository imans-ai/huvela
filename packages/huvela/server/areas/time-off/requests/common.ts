/**
 * What the group's commands share: loading a request with its periods, deciding who is acting (the
 * worker, a manager on behalf of a report, HR) through the access module, and checking a set of
 * periods for a type (shape, quantity in the type's unit, collisions with Absences and with the
 * relationship's other open requests).
 */
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate, type LocalTime, TimeZone, today } from '../../../kernel/time';
import { type TypeFacts, away, typeFacts } from '../entitlements/absence-core';
import { MANAGE, REQUEST, authorizeAbout } from '../entitlements/access';
import { Quantity } from '../entitlements/domain/quantity';
import { type DayPart, type Period, periodProblems, periodsOverlap } from '../entitlements/domain/units';
import { type RelationshipAnchors, anchorsOf } from '../entitlements/lots';
import { quantityOf } from '../entitlements/units';
import type { Requester } from './domain/lifecycle';
import { notFound, refuse } from './errors';
import { timeOffRequest, timeOffRequestPeriod } from './schema';

export type RequestRow = typeof timeOffRequest.$inferSelect;
export type PeriodRow = typeof timeOffRequestPeriod.$inferSelect;

/** A period as the forms send it. */
export interface PeriodInput {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly dayPart: DayPart;
  readonly startTime?: LocalTime | null;
  readonly endTime?: LocalTime | null;
}

/** A request row with its periods, locked when asked. */
export async function loadRequest(ctx: OperationContext, requestId: Id, options: { lock?: boolean } = {}): Promise<{ row: RequestRow; periods: PeriodRow[] }> {
  const query = ctx.tx.select().from(timeOffRequest)
    .where(and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.id, requestId)));
  const [row] = options.lock ? await query.for('update') : await query.limit(1);
  if (!row) throw notFound();
  const periods = await ctx.tx.select().from(timeOffRequestPeriod)
    .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), eq(timeOffRequestPeriod.requestId, row.id)))
    .orderBy(asc(timeOffRequestPeriod.sequence));
  return { row, periods };
}

export const periodOf = (row: PeriodRow): Period => ({ startsOn: row.startsOn, endsOn: row.endsOn, dayPart: row.dayPart, startTime: row.startTime, endTime: row.endTime });

export const firstDay = (periods: readonly { startsOn: LocalDate }[]): LocalDate => periods.map(period => period.startsOn).reduce((a, b) => LocalDate.min(a, b));
export const lastDay = (periods: readonly { endsOn: LocalDate }[]): LocalDate => periods.map(period => period.endsOn).reduce((a, b) => LocalDate.max(a, b));

/**
 * Who is acting for a relationship, authorized through the access module: the worker for themself
 * and a manager for a current report under this area's `huvela.time_off.request` (the self and
 * reporting-line rules), HR for anyone their Grant of `huvela.time_off.manage` reaches. Tried in
 * that order; the last refusal is the answer.
 */
export async function actingFor(ctx: OperationContext, relationship: RelationshipAnchors): Promise<{ requestedBy: Requester; requesterPersonId: Id | null }> {
  const linked = await linkedPersonOf(ctx);
  if (linked !== null && linked === relationship.personId) {
    await authorizeAbout(ctx, { capability: REQUEST, relationship, selfOnly: true });
    return { requestedBy: 'self', requesterPersonId: null };
  }
  if (ctx.can(MANAGE)) {
    try {
      await authorizeAbout(ctx, { capability: MANAGE, relationship });
      return { requestedBy: 'hr', requesterPersonId: linked };
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || (error.code !== 'no_access' && error.code !== 'no_permission')) throw error;
    }
  }
  await authorizeAbout(ctx, { capability: REQUEST, relationship });
  return { requestedBy: 'manager', requesterPersonId: linked };
}

/** The type as a reader other than the worker may see it: its code when its visibility is `category`. */
export const shownCodeOf = (type: Pick<TypeFacts, 'code' | 'managerVisibility'>): string | null => (type.managerVisibility === 'category' ? type.code : null);

/** The relationship a form names, or the viewer's own single active relationship. */
export async function relationshipFor(ctx: OperationContext, relationshipId: Id | null | undefined): Promise<RelationshipAnchors> {
  if (relationshipId) return anchorsOf(ctx, relationshipId);
  const linked = await linkedPersonOf(ctx);
  if (!linked) throw refuse('invalid_input', 'no_linked_person');
  const active = await people(ctx).relationshipsOf(ctx, { personId: linked, on: today(ctx.clock, TimeZone.utc) });
  const only = active[0];
  if (!only || active.length > 1) throw refuse('invalid_input', 'relationship_required', ['relationshipId']);
  return anchorsOf(ctx, only.relationshipId);
}

/** The checked periods of a request for a type: their shape, their quantity, and no collision. */
export interface CheckedPeriods {
  readonly type: TypeFacts;
  readonly periods: readonly (Period & { readonly quantity: Quantity })[];
  readonly quantity: Quantity;
  readonly assumed: boolean;
}

/** Statutory Brazilian vacation uses the separate proposal door, which checks the entire lot's split. */
export function needsVacationProgramming(type: TypeFacts): boolean {
  return type.entitlementSource.kind === 'regime' && type.entitlementSource.code === 'br.clt_vacation';
}

export async function checkPeriods(ctx: OperationContext, input: { relationship: RelationshipAnchors; absenceTypeCode: string; periods: readonly PeriodInput[]; excludeRequestId?: Id | null }): Promise<CheckedPeriods> {
  if (input.periods.length === 0) throw refuse('invalid_input', 'periods_required', ['periods']);
  if (input.periods.length > 10) throw refuse('invalid_input', 'too_many_periods', ['periods']);
  const sorted = [...input.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));
  const first = firstDay(sorted);
  const type = await typeFacts(ctx, { code: input.absenceTypeCode, legalEntityId: input.relationship.legalEntityId, on: first });
  if (!type) throw refuse('invalid_input', 'unknown_type', ['absenceTypeCode']);
  if (needsVacationProgramming(type)) throw refuse('domain_rule_violated', 'vacation_use_proposal', ['absenceTypeCode']);
  const periods: Period[] = sorted.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime ?? null, endTime: period.endTime ?? null }));
  periods.forEach((period, index) => {
    const problem = periodProblems(period, { partialAllowed: type.partialDays })[0];
    if (problem) throw refuse('invalid_input', problem, ['periods', String(index)]);
    const previous = periods[index - 1];
    if (previous && periodsOverlap(previous, period)) throw refuse('invalid_input', 'periods_overlap', ['periods', String(index)]);
  });
  if (LocalDate.compare(first, input.relationship.start) < 0 || (input.relationship.end && LocalDate.compare(lastDay(periods), input.relationship.end) > 0)) {
    throw refuse('invalid_input', 'outside_relationship', ['periods']);
  }
  const counted: (Period & { quantity: Quantity })[] = [];
  let assumed = false;
  for (const period of periods) {
    const count = await quantityOf(ctx, { relationshipId: input.relationship.id, unit: type.unit, periods: [period] });
    if (count.state === 'unknown') throw refuse('domain_rule_violated', 'quantity_unknown', ['periods'], { date: count.missing[0] ?? first });
    assumed = assumed || count.assumed;
    counted.push({ ...period, quantity: count.quantity });
  }
  const quantity = Quantity.sum(counted.map(period => period.quantity));
  if (!Quantity.isPositive(quantity)) throw refuse('invalid_input', 'nothing_to_take', ['periods']);
  await checkCollisions(ctx, input.relationship.id, periods, input.excludeRequestId ?? null);
  return { type, periods: counted, quantity, assumed };
}

/** No period may overlap an Absence of the relationship, nor a period of its other open requests. */
export async function checkCollisions(ctx: OperationContext, relationshipId: Id, periods: readonly Period[], excludeRequestId: Id | null): Promise<void> {
  const from = firstDay(periods);
  const to = lastDay(periods);
  const entries = (await away(ctx, { relationshipIds: [relationshipId], from, to })).get(relationshipId) ?? [];
  for (const entry of entries) {
    const other: Period = { startsOn: entry.from, endsOn: entry.to, dayPart: entry.coverage === 'full_day' ? 'full' : entry.dayPart, startTime: entry.startTime, endTime: entry.endTime };
    if (periods.some(period => periodsOverlap(period, other))) throw refuse('domain_rule_violated', 'overlaps_absence', ['periods'], { from: entry.from, to: entry.to });
  }
  const open = await ctx.tx.select({ id: timeOffRequest.id }).from(timeOffRequest)
    .where(and(
      eq(timeOffRequest.organizationId, ctx.organization.id),
      eq(timeOffRequest.relationshipId, relationshipId),
      inArray(timeOffRequest.state, ['pending', 'returned']),
      ...(excludeRequestId ? [ne(timeOffRequest.id, excludeRequestId)] : []),
    ));
  if (open.length === 0) return;
  const others = await ctx.tx.select().from(timeOffRequestPeriod)
    .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, open.map(item => item.id))));
  for (const row of others) {
    if (periods.some(period => periodsOverlap(period, periodOf(row)))) throw refuse('domain_rule_violated', 'overlaps_request', ['periods'], { from: row.startsOn, to: row.endsOn });
  }
}

/** Replaces a request's periods; returns the ids of the rows written, for the command's audit event. */
export async function writePeriods(ctx: CommandContext, requestId: Id, periods: CheckedPeriods['periods']): Promise<Id[]> {
  await ctx.tx.delete(timeOffRequestPeriod).where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), eq(timeOffRequestPeriod.requestId, requestId)));
  const rows = await ctx.tx.insert(timeOffRequestPeriod).values(periods.map((period, index) => ({
    organizationId: ctx.organization.id,
    requestId,
    sequence: index + 1,
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    dayPart: period.dayPart,
    startTime: period.startTime ?? null,
    endTime: period.endTime ?? null,
    quantity: period.quantity,
  }))).returning({ id: timeOffRequestPeriod.id });
  return rows.map(row => row.id);
}

/** The written periods, named in a command's audit event. */
export const periodChanges = (ids: readonly Id[]) => ids.map(id => ({ table: timeOffRequestPeriod, id, fields: [timeOffRequestPeriod.startsOn, timeOffRequestPeriod.endsOn] }));
