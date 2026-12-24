/**
 * The Time Period Calendar and its Time Periods.
 *
 * - `saveTimePeriodCalendar(ctx, { legalEntityId, establishmentId?, startDay, competenceRule,
 *   reviewDays, closingDays, managerReviewGate?, effectiveFrom })`: Host Permission
 *   `huvela.time.configure` (an Organization setting); a new version of a place's calendar from a
 *   date. It opens the periods from the one containing `effectiveFrom` to the one containing today
 *   (at most the three newest) with their sheets, and schedules the roll that opens the next one.
 * - `timePeriodCalendars(ctx, { legalEntityId? })`, `timePeriods(ctx, { legalEntityId?, from?, to?,
 *   openOnly? })`.
 *
 * Due work `worktime.periodRoll`: on the first day of each period, opens it and its sheets, and
 * schedules itself for the next one. A Time Period asks the registered Pay Period source for the
 * Pay Period it belongs to and keeps the answer as an opaque reference.
 */
import { and, asc, desc, eq, gte, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { employmentContext, getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, today } from '../../../kernel/time';
import { actorId } from '../treatment/shared';
import { type CalendarRule, type PeriodRange, type PeriodState, checkRule, nextPeriod, periodContaining, periodState, periodsBetween } from './domain/periods';
import { CONFIGURE_PERMISSION, periodCalendarKind, timePeriodKind } from './kinds';
import { payPeriodSource } from './ports';
import { type CompetenceRule, worktimePeriodCalendar, worktimeTimePeriod } from './schema';
import { refuse } from './shared';
import { openPeriodSheets } from './sheets';

export type CalendarRow = typeof worktimePeriodCalendar.$inferSelect;
export type PeriodRow = typeof worktimeTimePeriod.$inferSelect;

export const periodRollWork = defineWorkKind('worktime.periodRoll', z.object({ calendarId: Id.schema }));

export interface CalendarInput extends CalendarRule {
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly effectiveFrom: LocalDate;
  readonly managerReviewGate?: boolean;
  /** For deterministic demo data; otherwise a new id is made. */
  readonly id?: Id;
}

export interface CalendarView extends CalendarRule {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly effectiveFrom: LocalDate;
  readonly managerReviewGate: boolean;
}

export interface PeriodView extends PeriodRange {
  readonly id: Id;
  readonly calendarId: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly state: PeriodState;
  /** The Pay Period it belongs to, opaque, or `null`. */
  readonly payPeriodRef: string | null;
}

const ruleOf = (row: CalendarRow): CalendarRule => ({ startDay: row.startDay, competenceRule: row.competenceRule, reviewDays: row.reviewDays, closingDays: row.closingDays });

export async function acquisitionReviewDeadline(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  const work = await employmentContext(ctx, { relationshipId, date });
  const calendar = await calendarFor(ctx, { legalEntityId: work.legalEntity.id, establishmentId: work.establishment === 'unknown' ? null : work.establishment.id, date });
  if (!calendar) return null;
  const deadline = periodContaining(ruleOf(calendar), date).reviewDeadline;
  return Instant.startOfDay(LocalDate.addDays(deadline, 1), work.timeZone.zone);
}

export const calendarView = (row: CalendarRow): CalendarView => ({
  id: row.id,
  legalEntityId: row.legalEntityId,
  establishmentId: row.establishmentId,
  effectiveFrom: row.effectiveFrom,
  managerReviewGate: row.managerReviewGate,
  ...ruleOf(row),
});

export function periodView(row: PeriodRow, on: LocalDate): PeriodView {
  return {
    id: row.id,
    calendarId: row.calendarId,
    legalEntityId: row.legalEntityId,
    establishmentId: row.establishmentId,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    competence: row.competence,
    reviewDeadline: row.reviewDeadline,
    closingDate: row.closingDate,
    payPeriodRef: row.payPeriodRef,
    state: periodState({ endsOn: row.endsOn, closedAt: row.closedAt }, on),
  };
}

/** Today in a Legal Entity's zone. */
export async function entityToday(ctx: OperationContext, legalEntityId: Id): Promise<LocalDate> {
  return today(ctx.clock, (await getLegalEntity(ctx, { id: legalEntityId })).timeZone);
}

/** The calendar in force for a place on a date: the Establishment's, else the Legal Entity's. */
export async function calendarFor(ctx: OperationContext, input: { legalEntityId: Id; establishmentId: Id | null; date: LocalDate }): Promise<CalendarRow | null> {
  const rows = await ctx.tx.select().from(worktimePeriodCalendar)
    .where(and(
      eq(worktimePeriodCalendar.organizationId, ctx.organization.id),
      eq(worktimePeriodCalendar.legalEntityId, input.legalEntityId),
      lte(worktimePeriodCalendar.effectiveFrom, input.date),
    ))
    .orderBy(desc(worktimePeriodCalendar.effectiveFrom), desc(worktimePeriodCalendar.recordedAt));
  return rows.find(row => input.establishmentId !== null && row.establishmentId === input.establishmentId)
    ?? rows.find(row => row.establishmentId === null)
    ?? null;
}

/** The period of a calendar that contains a date, opened when missing (inside a command). */
export async function ensurePeriod(ctx: CommandContext, calendar: CalendarRow, date: LocalDate): Promise<PeriodRow> {
  const range = periodContaining(ruleOf(calendar), date);
  const find = async () => (await ctx.tx.select().from(worktimeTimePeriod)
    .where(and(eq(worktimeTimePeriod.organizationId, ctx.organization.id), eq(worktimeTimePeriod.calendarId, calendar.id), eq(worktimeTimePeriod.startsOn, range.startsOn))))[0];
  const existing = await find();
  if (existing) return existing;
  const payPeriodRef = await payPeriodSource()?.payPeriodOf(ctx, { legalEntityId: calendar.legalEntityId, competence: range.competence, startsOn: range.startsOn, endsOn: range.endsOn }) ?? null;
  const [row] = await ctx.tx.insert(worktimeTimePeriod).values({
    organizationId: ctx.organization.id,
    calendarId: calendar.id,
    legalEntityId: calendar.legalEntityId,
    establishmentId: calendar.establishmentId,
    ...range,
    payPeriodRef,
  }).onConflictDoNothing().returning();
  if (!row) {
    const raced = await find();
    if (!raced) throw new TypeError('A Time Period was neither inserted nor found');
    return raced;
  }
  await recordAuditEvent(ctx, {
    action: 'worktime.time_period.opened',
    subject: { kind: timePeriodKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: worktimeTimePeriod, id: row.id, fields: [{ column: worktimeTimePeriod.startsOn, to: row.startsOn }, { column: worktimeTimePeriod.endsOn, to: row.endsOn }] }],
  });
  return row;
}

/** Schedules the roll that opens the calendar's next period on its first day. */
async function scheduleRoll(ctx: CommandContext, calendar: CalendarRow, after: Pick<PeriodRange, 'endsOn'>): Promise<void> {
  const next = nextPeriod(ruleOf(calendar), after);
  const zone = (await getLegalEntity(ctx, { id: calendar.legalEntityId })).timeZone;
  await schedule(ctx, periodRollWork, {
    subject: { kind: periodCalendarKind, id: calendar.id },
    key: `${calendar.id}:${next.startsOn}`,
    due: { date: next.startsOn, timeZone: zone },
    payload: { calendarId: calendar.id },
  });
}

export const saveTimePeriodCalendar = defineCommand('worktime.saveTimePeriodCalendar', async (ctx, input: CalendarInput): Promise<CalendarView> => {
  if (!ctx.can(CONFIGURE_PERMISSION)) throw refuse('no_access', 'configure_required');
  const problem = checkRule(input);
  if (problem !== null) throw refuse('invalid_input', problem.rule, problem.field);
  if (!(['end_month', 'start_month'] as readonly string[]).includes(input.competenceRule)) throw refuse('invalid_input', 'competence_rule_unknown', 'competenceRule');
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const effectiveFrom = LocalDate.parse(input.effectiveFrom);
  const [row] = await ctx.tx.insert(worktimePeriodCalendar).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    legalEntityId: input.legalEntityId,
    establishmentId: input.establishmentId ?? null,
    startDay: input.startDay,
    competenceRule: input.competenceRule as CompetenceRule,
    reviewDays: input.reviewDays,
    closingDays: input.closingDays,
    effectiveFrom,
    managerReviewGate: input.managerReviewGate ?? true,
    recordedAt: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning();
  if (!row) throw new TypeError('The Time Period Calendar was not inserted');
  await recordAuditEvent(ctx, {
    action: 'worktime.period_calendar.saved',
    subject: { kind: periodCalendarKind, id: row.id, legalEntityId: input.legalEntityId },
    changes: [{ table: worktimePeriodCalendar, id: row.id, fields: [
      { column: worktimePeriodCalendar.startDay, to: input.startDay },
      { column: worktimePeriodCalendar.effectiveFrom, to: effectiveFrom },
      { column: worktimePeriodCalendar.managerReviewGate, to: row.managerReviewGate },
    ] }],
  });
  const on = await entityToday(ctx, input.legalEntityId);
  const ranges = periodsBetween(ruleOf(row), effectiveFrom, LocalDate.max(on, effectiveFrom));
  let last: PeriodRow | null = null;
  for (const range of ranges) {
    last = await ensurePeriod(ctx, row, range.startsOn);
    await openPeriodSheets(ctx, last);
  }
  if (last) await scheduleRoll(ctx, row, last);
  return calendarView(row);
});

/** The roll: opens the period containing today and its sheets, then schedules the next one. */
export async function rollPeriod(ctx: CommandContext, work: { readonly payload: { calendarId: Id } }): Promise<void> {
  const [calendar] = await ctx.tx.select().from(worktimePeriodCalendar)
    .where(and(eq(worktimePeriodCalendar.organizationId, ctx.organization.id), eq(worktimePeriodCalendar.id, work.payload.calendarId)));
  if (!calendar) return;
  const on = await entityToday(ctx, calendar.legalEntityId);
  // A newer version of the same place's calendar takes over its own roll.
  const current = await calendarFor(ctx, { legalEntityId: calendar.legalEntityId, establishmentId: calendar.establishmentId, date: on });
  if (!current || current.id !== calendar.id) {
    await recordAuditEvent(ctx, { action: 'worktime.time_period.roll_superseded', subject: { kind: periodCalendarKind, id: calendar.id, legalEntityId: calendar.legalEntityId } });
    return;
  }
  const period = await ensurePeriod(ctx, calendar, on);
  const opened = await openPeriodSheets(ctx, period);
  await recordAuditEvent(ctx, { action: 'worktime.time_period.rolled', subject: { kind: timePeriodKind, id: period.id, legalEntityId: period.legalEntityId }, reason: `${opened} sheets opened` });
  await scheduleRoll(ctx, calendar, period);
}

export const timePeriodCalendars = defineQuery('worktime.timePeriodCalendars', async (ctx, input: { legalEntityId?: Id | null }): Promise<readonly CalendarView[]> => {
  const rows = await ctx.tx.select().from(worktimePeriodCalendar)
    .where(and(eq(worktimePeriodCalendar.organizationId, ctx.organization.id), input.legalEntityId ? eq(worktimePeriodCalendar.legalEntityId, input.legalEntityId) : undefined))
    .orderBy(asc(worktimePeriodCalendar.legalEntityId), desc(worktimePeriodCalendar.effectiveFrom));
  return rows.map(calendarView);
});

/** Views of period rows, each with its state on today in its Legal Entity's zone. */
export async function periodViews(ctx: OperationContext, rows: readonly PeriodRow[]): Promise<PeriodView[]> {
  const days = new Map<Id, LocalDate>();
  const views: PeriodView[] = [];
  for (const row of rows) {
    let on = days.get(row.legalEntityId);
    if (on === undefined) {
      on = await entityToday(ctx, row.legalEntityId);
      days.set(row.legalEntityId, on);
    }
    views.push(periodView(row, on));
  }
  return views;
}

export const timePeriods = defineQuery('worktime.timePeriods', async (ctx, input: { legalEntityId?: Id | null; from?: LocalDate | null; to?: LocalDate | null; openOnly?: boolean | null }): Promise<readonly PeriodView[]> => {
  const rows = await ctx.tx.select().from(worktimeTimePeriod)
    .where(and(
      eq(worktimeTimePeriod.organizationId, ctx.organization.id),
      input.legalEntityId ? eq(worktimeTimePeriod.legalEntityId, input.legalEntityId) : undefined,
      input.from ? gte(worktimeTimePeriod.endsOn, LocalDate.parse(input.from)) : undefined,
      input.to ? lte(worktimeTimePeriod.startsOn, LocalDate.parse(input.to)) : undefined,
      input.openOnly ? isNull(worktimeTimePeriod.closedAt) : undefined,
    ))
    .orderBy(desc(worktimeTimePeriod.startsOn))
    .limit(200);
  return periodViews(ctx, rows);
});

export async function findPeriod(ctx: OperationContext, id: Id): Promise<PeriodRow> {
  const [row] = await ctx.tx.select().from(worktimeTimePeriod)
    .where(and(eq(worktimeTimePeriod.organizationId, ctx.organization.id), eq(worktimeTimePeriod.id, id)));
  if (!row) throw refuse('not_found', 'period_not_found', 'timePeriodId');
  return row;
}

export async function findCalendar(ctx: OperationContext, id: Id): Promise<CalendarRow> {
  const [row] = await ctx.tx.select().from(worktimePeriodCalendar)
    .where(and(eq(worktimePeriodCalendar.organizationId, ctx.organization.id), eq(worktimePeriodCalendar.id, id)));
  if (!row) throw refuse('not_found', 'calendar_not_found');
  return row;
}
