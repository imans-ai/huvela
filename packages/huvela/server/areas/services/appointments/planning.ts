import { and, eq, gt, inArray, lt } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { audienceMatches } from '../../../kernel/audience';
import { addBusinessDays, calendarOfEstablishment, isBusinessDay } from '../../../kernel/calendar';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { statuses } from '../../people';
import { type DeskRow, deskByKey, findDesk } from '../desk/desks';
import { agentReach, eligibleAgents } from '../requests/keys';
import { computeSlots } from './domain/slots';
import { registeredAppointmentType } from './ports';
import { type AppointmentRow, servicesAppointment as appointments, servicesAppointmentType as types, servicesAvailabilityBlock as blocks, servicesAvailabilityWindow as windows } from './schema';
import { denied, missing, refuse } from './store';
import { HANDLE, SELF, type Terms } from './terms';

export interface Plan { key: string; terms: Terms; desk: DeskRow; audienceVersionId: Id | null }
export type Window = typeof windows.$inferSelect;
export type DateRange = { from: LocalDate; to: LocalDate };
export type Requester = 'self' | 'agent' | 'manager';

export async function planOf(ctx: OperationContext, key: string): Promise<Plan> {
  const registered = registeredAppointmentType(key);
  if (registered) {
    const desk = await deskByKey(ctx, registered.desk);
    if (!desk) throw missing();
    return { key, terms: registered.terms, desk, audienceVersionId: null };
  }
  const [row] = await ctx.tx.select().from(types).where(and(eq(types.organizationId, ctx.organization.id), eq(types.key, key)));
  if (!row) throw missing();
  return { key, terms: row.terms, desk: await findDesk(ctx, row.deskId), audienceVersionId: row.audienceVersionId };
}

export function reach(facts: EmploymentFacts, plan: Pick<Plan, 'terms'> & { deskId: Id }, id = facts.relationshipId) {
  return { id, requesterPersonId: facts.personId, requesterRelationshipId: facts.relationshipId, subjectPersonId: null,
    subjectRelationshipId: null, dataSubjectPersonId: facts.personId, dataSubjectRelationshipId: facts.relationshipId,
    legalEntityId: facts.legalEntityId, deskId: plan.deskId, restricted: plan.terms.restricted, dataClass: plan.terms.dataClass, subjectSees: false };
}

export async function targetOf(ctx: OperationContext, plan: Plan, relationshipId: Id, opener: Requester, existing = false) {
  const access = await accessContext(ctx);
  const target = await people(ctx).employment(ctx, { relationshipId });
  if (!target || (!existing && plan.terms.retired) || target.start > access.today || (target.end && target.end < access.today)) throw missing();
  if (opener === 'agent') {
    if (!ctx.can(HANDLE) || !(await agentReach(ctx, [reach(target, { deskId: plan.desk.id, terms: plan.terms })])).has(relationshipId)) throw missing();
  }
  else if (!ctx.can(opener === 'manager' ? 'huvela.team.use' : SELF) || access.stage !== 'worker' || !plan.terms.bookableBy.includes(opener)) throw denied();
  else if (opener === 'self' && target.personId !== access.personId) throw missing();
  else if (opener === 'manager' && (plan.terms.restricted || !(await Promise.all(access.relationshipIds.map(id =>
    people(ctx).reports(ctx, { managerRelationshipId: id, on: access.today, depth: 1 })))).some(ids => ids.includes(relationshipId)))) throw missing();
  if (!existing && plan.audienceVersionId && !await audienceMatches(ctx, { version: plan.audienceVersionId, relationshipId, on: access.today })) throw missing();
  return target;
}

export function checkRange({ from, to }: DateRange) {
  if (!LocalDate.is(from) || !LocalDate.is(to) || to < from || LocalDate.daysBetween(from, to) > 90) throw refuse('invalid_range', 'invalid_input');
}

/** No absence type or reason leaves People; empty/unknown status does not invent an absence. */
export async function awayOn(ctx: OperationContext, agentId: Id, date: LocalDate) {
  const relationships = await people(ctx).relationshipsOf(ctx, { personId: agentId, on: date });
  if (relationships.length === 0) return false;
  const known = await statuses(ctx, { relationshipIds: relationships.map(r => r.relationshipId), date });
  return [...known.values()].some(status => status.away !== null);
}

export async function candidates(ctx: OperationContext, plan: Plan, target: EmploymentFacts, range: DateRange, options: { agentId?: Id; ignore?: Id; isAgent?: boolean; start?: Instant } = {}) {
  checkRange(range);
  const org = ctx.organization.id;
  const allowed = (await eligibleAgents(ctx, reach(target, { deskId: plan.desk.id, terms: plan.terms }), plan.desk))
    .map(agent => agent.personId).filter(id => !options.agentId || options.agentId === id);
  if (!allowed.length) return [];
  const availability = await ctx.tx.select().from(windows).where(and(eq(windows.organizationId, org), eq(windows.deskId, plan.desk.id), inArray(windows.agentId, allowed)));
  const lower = Instant.startOfDay(LocalDate.addDays(range.from, -1), TimeZone.utc);
  const upper = Instant.startOfDay(LocalDate.addDays(range.to, 2), TimeZone.utc);
  const taken = (await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, org), inArray(appointments.agentId, allowed),
    lt(appointments.start, upper), gt(appointments.busyUntil, lower)))).filter(a => a.state !== 'cancelled' && a.id !== options.ignore);
  const blocked = await ctx.tx.select().from(blocks).where(and(eq(blocks.organizationId, org), inArray(blocks.agentId, allowed), lt(blocks.start, upper), gt(blocks.end, lower)));
  const now = ctx.clock.now();
  const results = [];
  const calendars = new Map<Id, Awaited<ReturnType<typeof calendarOfEstablishment>>>();
  const away = new Map<string, boolean>();
  for (const window of availability) {
    if (window.typeKeys.length && !window.typeKeys.includes(plan.key)) continue;
    const localToday = Instant.inZone(now, window.zone).date;
    const last = LocalDate.addDays(localToday, plan.terms.horizonDays);
    let calendar = calendars.get(window.establishmentId);
    if (!calendar) {
      calendar = await calendarOfEstablishment(ctx, { establishmentId: window.establishmentId, on: localToday });
      calendars.set(window.establishmentId, calendar);
    }
    const lead = options.isAgent || !plan.terms.leadDays ? null : await addBusinessDays(ctx, { calendar, from: localToday, days: plan.terms.leadDays, dayKind: 'labour' });
    if (lead?.status === 'stale_dataset') continue;
    for (let date = LocalDate.max(range.from, window.validFrom); date <= range.to && date <= last; date = LocalDate.addDays(date, 1)) {
      if (LocalDate.dayOfWeek(date) !== window.weekday || date < (lead?.date ?? localToday) || (window.validUntil && date > window.validUntil) || (target.end && date > target.end)) continue;
      const day = await isBusinessDay(ctx, { calendar, date, dayKind: 'labour' });
      if (day.status !== 'found' || !day.business) continue;
      const awayKey = `${window.agentId}:${date}`;
      if (!away.has(awayKey)) away.set(awayKey, await awayOn(ctx, window.agentId, date));
      if (away.get(awayKey)) continue;
      const own = taken.filter(a => a.agentId === window.agentId);
      const busy = [...own.map(a => ({ start: a.start, end: a.busyUntil })), ...blocked.filter(b => b.agentId === window.agentId)];
      const load = own.filter(a => Instant.inZone(a.start, window.zone).date === date).length;
      for (const slot of computeSlots({ date, zone: window.zone, start: window.start, end: window.end, minutes: plan.terms.minutes, buffer: plan.terms.buffer, busy })) {
        if (slot.start > now && (!options.start || options.start === slot.start)) results.push({ ...slot, zone: window.zone, agentId: window.agentId, load });
      }
    }
  }
  return results.sort((a, b) => a.start.localeCompare(b.start) || a.load - b.load || a.agentId.localeCompare(b.agentId) || a.zone.localeCompare(b.zone));
}

export function rowReach(row: AppointmentRow) {
  return reach({ ...row, start: LocalDate.parse(row.start.slice(0, 10)), end: null }, row, row.id);
}
