/**
 * The days an Organization adds to a calendar: a public holiday the Country Pack does not ship (a
 * Brazilian municipality's, or any holiday in a country on the `generic` pack) or a day the
 * employer observes, on a whole Legal Entity or on one Establishment. Added and removed by command;
 * a removed day keeps its row. Each write reports its date to the Watched Stream `calendar.day` and
 * publishes `calendar.day.changed.v1` in its own transaction (`streams.ts`).
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand } from '../http';
import { type Id, defineSubjectKind, newId } from '../ids';
import { publish } from '../outbox';
import { reportWrite } from '../periods';
import { LocalDate } from '../time';
import { type Calendar, calendarOfEstablishment, calendarOfLegalEntity, organizationDaysOf, yearOf } from './calendars';
import { calendarDay, type OrganizationDayKind } from './schema';
import { type DayChange, calendarDayChanged, calendarDayStream } from './streams';

export const calendarDayKind = defineSubjectKind('calendar_day');

export interface CalendarDayInput {
  /** The Legal Entity, for a day on all of it; may be left out when the Establishment is given. */
  readonly legalEntityId?: Id | null;
  /** The Establishment, for a day on it only. */
  readonly establishmentId?: Id | null;
  readonly date: LocalDate;
  readonly kind: OrganizationDayKind;
  readonly label: string;
  /** The law or decision that makes it a holiday. */
  readonly source?: string | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export interface CalendarDayView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly date: LocalDate;
  readonly kind: OrganizationDayKind;
  readonly label: string;
  readonly source: string | null;
  readonly removed: boolean;
  readonly version: number;
}

type DayRow = typeof calendarDay.$inferSelect;

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.calendar.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `calendar: ${rule}`,
    details: field ? { issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

const viewOf = (row: DayRow): CalendarDayView => ({
  id: row.id,
  legalEntityId: row.legalEntityId,
  establishmentId: row.establishmentId,
  date: row.date,
  kind: row.kind,
  label: row.label,
  source: row.source,
  removed: row.removedAt !== null,
  version: row.version,
});

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** The calendar a new day goes on, checked through the structure module. */
async function calendarFor(ctx: OperationContext, input: CalendarDayInput): Promise<Calendar> {
  if (input.establishmentId) {
    const calendar = await calendarOfEstablishment(ctx, { establishmentId: input.establishmentId, on: input.date });
    if (input.legalEntityId && input.legalEntityId !== calendar.legalEntity.id) throw refuse('invalid_input', 'establishment_of_another_legal_entity', 'establishmentId');
    return calendar;
  }
  if (input.legalEntityId) return calendarOfLegalEntity(ctx, { legalEntityId: input.legalEntityId });
  throw refuse('invalid_input', 'scope_required', 'establishmentId');
}

async function findDay(ctx: OperationContext, id: Id): Promise<DayRow> {
  const [row] = await ctx.tx.select().from(calendarDay)
    .where(and(eq(calendarDay.organizationId, ctx.organization.id), eq(calendarDay.id, id)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'calendar_day' }, message: 'calendar: no calendar_day' });
  return row;
}

/**
 * Tells the periods kernel and subscribers that the kind of the day's date changed on its calendar:
 * the stream's subject is the Establishment for a day on one, the Legal Entity otherwise.
 */
async function reportDay(ctx: CommandContext, row: DayRow, change: DayChange): Promise<void> {
  const from = row.date;
  const to = LocalDate.addDays(row.date, 1);
  await reportWrite(ctx, {
    stream: calendarDayStream.name,
    subjectId: row.establishmentId ?? row.legalEntityId,
    from,
    to,
    cause: { kind: 'calendar_day', id: row.id },
  });
  await publish(ctx, calendarDayChanged, {
    subject: { kind: calendarDayKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { dayId: row.id, legalEntityId: row.legalEntityId, establishmentId: row.establishmentId, from, to, change },
  });
}

const actorId = (ctx: CommandContext) => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);

/**
 * Adds a day to a Legal Entity's or an Establishment's calendar. Refused when the same day of the
 * same kind is already there, or when a public holiday is one the Country Pack already ships for
 * the place. A lock watching the calendar over the date gets a Period Impact.
 */
export const addCalendarDay = defineCommand('calendar.addDay', async (ctx, input: CalendarDayInput): Promise<CalendarDayView> => {
  const label = text(input.label);
  if (!label) throw refuse('invalid_input', 'label_required', 'label');
  const calendar = await calendarFor(ctx, input);
  const days = await organizationDaysOf(ctx, calendar);
  const scope = calendar.establishment ? 'establishment' : 'legal_entity';
  if (days.some(day => day.date === input.date && day.kind === input.kind && day.on === scope)) throw refuse('domain_rule_violated', 'duplicate_day', 'date');
  if (input.kind === 'public_holiday') {
    const year = yearOf(calendar, LocalDate.parts(input.date).year, []);
    if (year.status === 'known' && year.holidays.some(holiday => holiday.date === input.date && holiday.origin === 'pack')) {
      throw refuse('domain_rule_violated', 'already_a_pack_holiday', 'date');
    }
  }
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(calendarDay).values({
    id,
    organizationId: ctx.organization.id,
    legalEntityId: calendar.legalEntity.id,
    establishmentId: calendar.establishment?.id ?? null,
    date: input.date,
    kind: input.kind,
    label,
    source: text(input.source),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'calendar.calendar_day.added',
    subject: { kind: calendarDayKind, id, legalEntityId: calendar.legalEntity.id },
    changes: [{ table: calendarDay, id, fields: [calendarDay.date, calendarDay.kind, calendarDay.label] }],
  });
  await reportDay(ctx, row!, 'added');
  return viewOf(row!);
});

/**
 * Removes an Organization day from its calendar (send the version last read). The row stays. A
 * lock watching the calendar over the date gets a Period Impact.
 */
export const removeCalendarDay = defineCommand('calendar.removeDay', async (ctx, input: { id: Id }): Promise<CalendarDayView> => {
  const row = await findDay(ctx, input.id);
  ctx.expectVersion(row.version);
  if (row.removedAt !== null) throw refuse('domain_rule_violated', 'already_removed', null);
  const [updated] = await ctx.tx.update(calendarDay)
    .set({ removedAt: ctx.clock.now(), removedBy: actorId(ctx), version: sql`${calendarDay.version} + 1` })
    .where(and(eq(calendarDay.organizationId, ctx.organization.id), eq(calendarDay.id, row.id), isNull(calendarDay.removedAt)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'calendar.calendar_day.removed',
    subject: { kind: calendarDayKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: calendarDay, id: row.id, fields: [calendarDay.removedAt] }],
  });
  await reportDay(ctx, row, 'removed');
  return viewOf(updated!);
});
