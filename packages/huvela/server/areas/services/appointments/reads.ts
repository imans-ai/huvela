import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { calendarOfEstablishment } from '../../../kernel/calendar';
import { defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { defineForYouSource } from '../../../kernel/nav';
import { desksByIds } from '../desk/desks';
import { accessTo, selfAppointments, viewOf } from './lifecycle';
import { type DateRange, awayOn, candidates, checkRange, planOf, targetOf } from './planning';
import { servicesAppointment as appointments, servicesAppointmentType as types, servicesAvailabilityBlock as blocks, servicesAvailabilityWindow as windows } from './schema';
import { denied, isDeskAgent, missing } from './store';
import { CONFIGURE, COPY, HANDLE, SELF } from './terms';

export const rangeInput = z.object({ from: LocalDate.schema, to: LocalDate.schema });
export const slotsInput = rangeInput.extend({ typeKey: z.string().min(1), relationshipId: Id.schema, opener: z.enum(['self', 'agent', 'manager']).optional() });

export const slots = defineQuery('services.appointmentSlots', async (ctx, input: z.output<typeof slotsInput>) => {
  const opener = input.opener ?? 'self';
  const plan = await planOf(ctx, input.typeKey);
  const target = await targetOf(ctx, plan, input.relationshipId, opener);
  const found = await candidates(ctx, plan, target, input, { isAgent: opener === 'agent' });
  const names = plan.terms.assignment === 'named' && !plan.terms.restricted
    ? await people(ctx).displayNames(ctx, { personIds: [...new Set(found.map(slot => slot.agentId))], purpose: 'everyday' })
    : new Map<Id, string>();
  const seen = new Set<string>();
  return found.flatMap(({ start, end, zone, agentId }) => {
    const named = plan.terms.assignment === 'named';
    const key = named ? `${start}:${agentId}` : start;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ start, end, zone, agentId: named ? agentId : null, agentName: names.get(agentId) ?? null }];
  });
});

export const appointmentCalendarFile = defineQuery('services.appointmentCalendarFile', async (ctx, input: { id: Id }) => {
  const [row] = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.id, input.id)));
  if (!row || !await accessTo(ctx, row) || row.state !== 'booked') throw missing();
  const escape = (text: string) => text.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, character => `\\${character}`);
  const date = (value: Instant) => value.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const title = row.terms.restricted ? 'Appointment' : row.terms.label;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Imans//Huvela//EN', 'BEGIN:VEVENT',
    `UID:${row.id}@huvela`, `DTSTAMP:${date(ctx.clock.now())}`, `DTSTART:${date(row.start)}`, `DTEND:${date(row.end)}`,
    `SEQUENCE:${row.version}`, `SUMMARY:${escape(title)}`, ...(row.terms.place ? [`LOCATION:${escape(row.terms.place)}`] : []), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
});

export const myAppointments = defineQuery('services.myAppointments', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(SELF)) throw denied();
  const { personId } = await accessContext(ctx);
  if (!personId) return [];
  const rows = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.personId, personId)))
    .orderBy(asc(appointments.start));
  if (!rows.length) return [];
  const visible = await selfAppointments(ctx);
  return rows.filter(row => visible.has(row.id)).map(row => viewOf(row));
});

export const appointmentsForYou = defineForYouSource({ key: 'services.next_appointment', permission: SELF,
  async items(ctx) {
    const next = (await myAppointments(ctx, {})).find(row => row.state === 'booked' && row.start > ctx.clock.now());
    return next ? [{ title: next.label ?? { key: `${COPY}.neutral` }, href: '/huvela/me/appointments', due: Instant.inZone(next.start, next.zone).date }] : [];
  },
});

export const appointmentOffer = defineQuery('services.appointmentOffer', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(SELF)) throw denied();
  const { personId, stage, today } = await accessContext(ctx);
  if (!personId || stage !== 'worker') return [];
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: today });
  const rows = await ctx.tx.select().from(types).where(eq(types.organizationId, ctx.organization.id)).orderBy(asc(types.key));
  const out = [];
  for (const row of rows) {
    const plan = await planOf(ctx, row.key);
    if (plan.terms.ownerModule !== 'services') continue;
    for (const relationship of relationships) {
      try {
        await targetOf(ctx, plan, relationship.relationshipId, 'self');
        const { label, modes, reason, place } = plan.terms;
        out.push({ key: row.key, relationshipId: relationship.relationshipId, label, modes, reason, place });
      }
      catch (error) {
        if (!(error instanceof Error && 'code' in error && (error.code === 'no_permission' || error.code === 'not_found'))) throw error;
      }
    }
  }
  return out;
});

export const appointmentTypeSettings = defineQuery('services.appointmentTypeSettings', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(CONFIGURE)) throw denied();
  const rows = await ctx.tx.select().from(types).where(eq(types.organizationId, ctx.organization.id)).orderBy(asc(types.key));
  const desks = await desksByIds(ctx, rows.map(row => row.deskId));
  return rows.map(row => ({ key: row.key, desk: desks.get(row.deskId)?.key ?? '', version: row.version, ...row.terms }));
});

export const deskCalendar = defineQuery('services.deskAppointmentCalendar', async (ctx, input: DateRange) => {
  if (!ctx.can(HANDLE)) throw denied();
  checkRange(input);
  const { personId } = await accessContext(ctx);
  if (!personId) return [];
  const org = ctx.organization.id;
  const from = Instant.startOfDay(input.from, TimeZone.utc);
  const to = Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc);
  const rows = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, org), lt(appointments.start, to), gt(appointments.busyUntil, from)));
  const blocked = await ctx.tx.select().from(blocks).where(and(eq(blocks.organizationId, org), lt(blocks.start, to), gt(blocks.end, from)));
  const ownWindows = await ctx.tx.select().from(windows).where(and(eq(windows.organizationId, org), eq(windows.agentId, personId)));
  const desks = await desksByIds(ctx, [...rows, ...blocked, ...ownWindows].map(row => row.deskId));
  const out = [];
  for (const row of rows) {
    const desk = desks.get(row.deskId);
    if (!desk || !await isDeskAgent(ctx, desk, row.legalEntityId)) continue;
    const detail = await accessTo(ctx, row) === 'agent' ? viewOf(row, true) : null;
    if (!detail && row.state === 'cancelled') continue;
    if (detail) {
      const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' });
      const { reason: _reason, outcomeNote: _note, cancellationReason: _cancel, ...logistics } = detail;
      out.push({ kind: 'appointment' as const, start: row.start, end: row.busyUntil, detail: logistics, name: names.get(row.personId) ?? null,
        agentAway: row.state === 'booked' && desk.leadPersonIds.includes(personId) && await awayOn(ctx, row.agentId, Instant.inZone(row.start, row.zone).date) });
    }
    else out.push({ kind: 'appointment' as const, start: row.start, end: row.busyUntil, detail: null, name: null, agentAway: false });
  }
  const ownDesks = new Set<Id>();
  for (const window of ownWindows) {
    const desk = desks.get(window.deskId);
    if (!desk || ownDesks.has(desk.id)) continue;
    const calendar = await calendarOfEstablishment(ctx, { establishmentId: window.establishmentId, on: window.validFrom });
    if (await isDeskAgent(ctx, desk, calendar.legalEntity.id)) ownDesks.add(desk.id);
  }
  for (const row of blocked) {
    if (ownDesks.has(row.deskId)) out.push({ kind: 'block' as const, start: row.start, end: row.end, detail: null, name: null, agentAway: false });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
});
