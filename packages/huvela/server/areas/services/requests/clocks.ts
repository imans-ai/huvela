import { and, asc, eq, inArray } from 'drizzle-orm';
import { addBusinessDays, isBusinessDay } from '../../../kernel/calendar';
import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { Instant, type LocalDate } from '../../../kernel/time';
import { servicesServiceVersion } from '../offer/schema';
import { afterDay, type Pause, targetDates } from './domain/levels';
import { calendarForRequest, levelSettingsOf } from './level-settings';
import { type EventRow, type RequestRow, servicesMessage, servicesMessageDelivery, servicesRequestEvent } from './schema';

export const TARGETS = ['firstResponse', 'resolution'] as const;
export type Target = (typeof TARGETS)[number];
export type TargetStatus = 'due_today' | 'overdue' | null;

export const isActive = (row: RequestRow) => row.state === 'open' || row.state === 'waiting_requester' || row.state === 'on_hold';

function pausesOf(events: readonly EventRow[], start: Instant): Pause[] {
  const pauses: Pause[] = [];
  let from: Instant | null = null;
  for (const event of events) {
    if (event.at < start) continue;
    const pause = event.toState === 'waiting_requester' || event.toState === 'resolved'
      || (event.toState === 'on_hold' && (event.holdReason === 'approval' || event.holdReason === 'scheduled'));
    const transition = event.fromState !== event.toState || event.kind === 'held' || event.kind === 'transferred';
    if (!transition) continue;
    if (pause) from ??= event.at;
    else if (from !== null) {
      if (from < event.at) pauses.push({ from, until: event.at });
      from = null;
    }
  }
  if (from !== null) pauses.push({ from, until: null });
  return pauses;
}

export async function requestClocks(ctx: OperationContext, row: RequestRow, suppliedEvents?: readonly EventRow[], measuredAt?: Instant, measuredTarget?: Target) {
  const empty = { firstResponse: null, resolution: null, pausedSince: null } as const;
  if (!measuredAt && !isActive(row)) return null;
  const org = ctx.organization.id;
  const [version] = await ctx.tx.select({ terms: servicesServiceVersion.terms }).from(servicesServiceVersion)
    .where(and(eq(servicesServiceVersion.organizationId, org), eq(servicesServiceVersion.id, row.serviceVersionId)));
  const targets = version?.terms.targets;
  if (!targets || (!targets.firstResponseDays && !targets.resolutionDays)) return null;
  const allEvents = suppliedEvents ?? await ctx.tx.select().from(servicesRequestEvent)
    .where(and(eq(servicesRequestEvent.organizationId, org), eq(servicesRequestEvent.requestId, row.id)))
    .orderBy(asc(servicesRequestEvent.at), asc(servicesRequestEvent.id));
  const events = measuredAt ? allEvents.filter(event => event.at <= measuredAt && !(event.at === measuredAt && event.toState === 'resolved')) : allEvents;
  const initialGate = events.find(event => event.kind === 'approval_started');
  const firstRelease = initialGate && events.find(event => event.kind === 'approved' || (event.kind === 'transferred' && event.holdReason !== 'approval')
    || (event.kind === 'resumed' && event.detail.outcome !== undefined));
  if (initialGate && !firstRelease) return null;
  const start = firstRelease?.at ?? row.submittedAt;
  const { calendar, settings } = await calendarForRequest(ctx, row);
  const { enabled } = await levelSettingsOf(ctx);
  const pauses = pausesOf(events.filter(event => event.kind !== 'approval_started'), start);
  const businessDay = (deskCalendar: typeof calendar) => async (date: LocalDate) => {
    const result = await isBusinessDay(ctx, { calendar: deskCalendar, date, dayKind: 'labour' });
    if (result.status !== 'found') throw staleCalendar;
    return result.business;
  };
  const firstDelivery = !measuredAt && targets.firstResponseDays && await ctx.tx.select({ at: servicesMessageDelivery.recordedAt }).from(servicesMessageDelivery)
    .innerJoin(servicesMessage, and(eq(servicesMessage.id, servicesMessageDelivery.messageId), eq(servicesMessage.organizationId, org)))
    .where(and(eq(servicesMessageDelivery.organizationId, org), eq(servicesMessageDelivery.requestId, row.id), eq(servicesMessage.authorKind, 'agent'),
      eq(servicesMessage.kind, 'reply'), eq(servicesMessageDelivery.outcome, 'delivered'), inArray(servicesMessageDelivery.method, ['in_app', 'in_person', 'phone'])))
    .orderBy(asc(servicesMessageDelivery.recordedAt)).limit(1);
  try {
    const transfers = await Promise.all(events.filter(event => event.kind === 'transferred' && event.at > start).map(async (event) => {
      const deskId = Id.schema.parse(event.detail.fromDeskId);
      const prior = (await calendarForRequest(ctx, { deskId, legalEntityId: row.legalEntityId })).calendar;
      return { at: event.at, zone: prior.timeZone, businessDay: businessDay(prior) };
    }));
    const dates = await targetDates({ ...targets, firstResponseDays: measuredTarget === 'resolution' || (firstDelivery && firstDelivery.length) ? null : targets.firstResponseDays,
      resolutionDays: measuredTarget === 'firstResponse' ? null : targets.resolutionDays,
      start, zone: calendar.timeZone, businessDay: businessDay(calendar), pauses, transfers,
    });
    return { ...dates, calendar, settings, enabled, pausedSince: pauses.at(-1)?.until === null ? pauses.at(-1)!.from : null };
  }
  catch (error) {
    if (error !== staleCalendar) throw error;
    return { ...empty, calendar, settings, enabled };
  }
}

const staleCalendar = Symbol('missing Desk calendar coverage');

/** The cutoff is exclusive: the first instant after the Desk's last reopening day. */
export async function reopenCutoff(ctx: OperationContext, row: RequestRow): Promise<Instant | null> {
  if (!row.resolvedAt || row.resolutionCode === 'duplicate') return null;
  if (row.reopenUntil) return row.reopenUntil;
  const { reopenDays } = await levelSettingsOf(ctx);
  const { calendar } = await calendarForRequest(ctx, row);
  const from = Instant.inZone(row.resolvedAt, calendar.timeZone).date;
  const due = await addBusinessDays(ctx, { calendar, from, days: reopenDays, dayKind: 'labour' });
  return due.status === 'found' ? afterDay(due.date, calendar.timeZone) : null;
}

export function targetStatus(clocks: Awaited<ReturnType<typeof requestClocks>>, now: Instant): TargetStatus {
  if (!clocks?.enabled) return null;
  const today = Instant.inZone(now, clocks.calendar.timeZone).date;
  const dates = TARGETS.flatMap((target) => {
    const date = clocks[target];
    return date ? [date] : [];
  });
  return dates.some(date => date < today) ? 'overdue' : dates.includes(today) ? 'due_today' : null;
}

export function requesterAim(clocks: Awaited<ReturnType<typeof requestClocks>>, now: Instant) {
  const aim = clocks?.enabled ? clocks.resolution : null;
  const stillWorking = !!(aim && clocks && now >= afterDay(aim, clocks.calendar.timeZone));
  return { expectedBy: stillWorking ? null : aim, stillWorking };
}
