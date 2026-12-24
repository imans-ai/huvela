import { and, eq, gt, gte } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext, authorize, readWithAccess } from '../../../kernel/access';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { findDesk } from '../desk/desks';
import { addNote } from '../requests/handling';
import { agentReach } from '../requests/keys';
import { deskRequest } from '../requests/lenses';
import { claimTicks } from './domain/slots';
import { type Plan, candidates, planOf, rowReach, targetOf } from './planning';
import { registeredAppointmentType } from './ports';
import { type AppointmentRow, servicesAppointment as appointments, servicesAppointmentSlotClaim as claims } from './schema';
import { appointmentKind, audit, denied, lockSchedule, missing, refuse } from './store';
import { APPOINTMENT_MODES, COPY, SELF } from './terms';
import { trackAppointmentRetention } from './privacy';

const ref = z.object({ appointmentId: Id.schema });
export const appointmentEvents = {
  booked: defineEventType('services.appointment.booked.v1', ref),
  changed: defineEventType('services.appointment.changed.v1', ref),
  cancelled: defineEventType('services.appointment.cancelled.v1', ref),
  completed: defineEventType('services.appointment.completed.v1', ref),
  noShow: defineEventType('services.appointment.noShow.v1', ref),
};

function notice(name: 'booked' | 'changed' | 'cancelled' | 'reminder' | 'reschedule_requested', mandatory: boolean) {
  const copy = `${COPY}.notifications.${name}`;
  return defineNotificationType({ key: `services.appointment_${name}`, labelKey: copy, titleKey: copy,
    bodyKey: `${COPY}.notifications.time`, categoryKey: `${COPY}.title`, channels: ['in_app'], mandatory,
    sensitivity: 'sensitive', params: { startsAt: null },
    link: () => name === 'reschedule_requested' ? '/huvela/services/appointments' : '/huvela/me/appointments',
  });
}

export const appointmentNotices = {
  booked: notice('booked', false), changed: notice('changed', true), cancelled: notice('cancelled', true), reminder: notice('reminder', false),
  reschedule_requested: notice('reschedule_requested', true),
};
const reminderInput = ref.extend({ version: z.number(), hours: z.number() });
export const appointmentReminder = defineWorkKind('services.appointmentReminder', reminderInput);

async function notify(ctx: CommandContext, row: AppointmentRow, name: keyof typeof appointmentNotices, key: string = name) {
  await emit(ctx, { type: appointmentNotices[name], recipients: [{ personId: name === 'reschedule_requested' ? row.agentId : row.personId }],
    subject: { kind: appointmentKind, id: row.id }, params: { startsAt: row.start }, key: `services:appointment:${row.id}:${row.version}:${key}` });
}

async function remind(ctx: CommandContext, row: AppointmentRow) {
  for (const hours of [24, 2]) {
    const due = Instant.minus(row.start, Duration.hours(hours));
    if (due > ctx.clock.now()) await schedule(ctx, appointmentReminder, { subject: { kind: appointmentKind, id: row.id },
      key: `${row.id}:${row.version}:${hours}`, due, payload: { appointmentId: row.id, version: row.version, hours } });
  }
}

export async function onAppointmentReminder(ctx: CommandContext, work: DueWork<z.infer<typeof reminderInput>>) {
  await lockSchedule(ctx);
  const row = await find(ctx, work.payload.appointmentId);
  if (!row || row.state !== 'booked' || row.version !== work.payload.version || row.start <= ctx.clock.now()) return;
  await notify(ctx, row, 'reminder', `reminder:${work.payload.hours}`);
  await audit(ctx, 'reminded', row.id, true);
}

const where = (ctx: OperationContext, id: Id) => and(eq(appointments.organizationId, ctx.organization.id), eq(appointments.id, id));
async function find(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(appointments).where(where(ctx, id));
  return row;
}

export function viewOf(row: AppointmentRow, agent = false) {
  const external = row.terms.ownerModule !== 'services';
  return { id: row.id, version: row.version, relationshipId: row.relationshipId, typeKey: row.terms.restricted ? null : row.typeKey,
    label: row.terms.restricted ? null : row.terms.label, start: row.start, end: row.end, zone: row.zone, mode: row.mode,
    place: row.terms.place, videoLink: row.mode === 'video' && row.state === 'booked' ? row.terms.videoLink : null, state: row.state,
    companyInitiated: row.companyInitiated, rescheduleRequested: row.rescheduleRequested !== null, cancellationReason: row.cancellationReason,
    reason: external ? null : row.reason, ...(agent && !external ? { outcomeNote: row.outcomeNote } : {}),
  };
}

export async function accessTo(ctx: OperationContext, row: AppointmentRow): Promise<'self' | 'agent' | null> {
  const access = await accessContext(ctx);
  if (ctx.can(SELF) && access.personId === row.personId && (await selfAppointments(ctx, row.id)).has(row.id)) return 'self';
  if ((!row.terms.restricted || access.personId === row.agentId) && (await agentReach(ctx, [rowReach(row)])).has(row.id)) return 'agent';
  return null;
}

/** Log the worker's own logistics through Access, including the neutral projection of an exam. */
export async function selfAppointments(ctx: OperationContext, id?: Id) {
  const rows = await readWithAccess(ctx, { capability: SELF, subjectKind: appointmentKind, selfOnly: true, logAllClasses: true,
    subject: { person: appointments.personId, relationship: appointments.relationshipId, legalEntity: appointments.legalEntityId },
    tables: appointments, fields: { id: ['employment'] },
    query: ({ where: scope, select }) => ctx.tx.select({ id: appointments.id, ...select }).from(appointments)
      .where(and(eq(appointments.organizationId, ctx.organization.id), id ? eq(appointments.id, id) : undefined, scope)),
  });
  return new Set(rows.filter(row => !row.accessHidden.length).map(row => row.id));
}

type Event = keyof typeof appointmentEvents;
async function notifyAppointmentOwner(ctx: CommandContext, row: AppointmentRow) {
  const owner = registeredAppointmentType(row.typeKey);
  if (owner?.terms.ownerModule !== row.terms.ownerModule) return;
  await owner.onBooking?.(ctx, { appointmentId: row.id, ownerRef: row.ownerRef, relationshipId: row.relationshipId, start: row.start, place: row.terms.place });
}

async function changed(ctx: CommandContext, row: AppointmentRow, event: Event, claimIds: readonly Id[] = []) {
  await audit(ctx, event === 'noShow' ? 'no_show' : event, row.id, true,
    claimIds.map(id => ({ table: claims, id, fields: [claims.agentId, claims.tick] })));
  await publish(ctx, appointmentEvents[event], { subject: { kind: appointmentKind, id: row.id }, legalEntityId: row.legalEntityId, data: { appointmentId: row.id } });
  if (event === 'booked' || event === 'changed' || event === 'cancelled') await notify(ctx, row, event);
  if (event === 'booked' || event === 'changed') {
    await notifyAppointmentOwner(ctx, row);
    await remind(ctx, row);
  }
  if (event === 'completed' || event === 'noShow' || event === 'cancelled') {
    const owner = registeredAppointmentType(row.typeKey);
    if (owner?.terms.ownerModule === row.terms.ownerModule) await owner.onOutcome?.(ctx, { appointmentId: row.id, ownerRef: row.ownerRef, state: event === 'noShow' ? 'no_show' : event });
  }
}

async function release(ctx: CommandContext, id: Id) {
  return (await ctx.tx.delete(claims).where(and(eq(claims.organizationId, ctx.organization.id), eq(claims.appointmentId, id))).returning({ id: claims.id })).map(row => row.id);
}

async function claim(ctx: CommandContext, row: AppointmentRow) {
  const ticks = claimTicks(row.start, row.busyUntil);
  const inserted = await ctx.tx.insert(claims).values(ticks.map(tick => ({ organizationId: ctx.organization.id, appointmentId: row.id, agentId: row.agentId, tick })))
    .onConflictDoNothing({ target: [claims.organizationId, claims.agentId, claims.tick] }).returning({ id: claims.id });
  if (inserted.length !== ticks.length) throw refuse('slot_unavailable');
  return inserted.map(({ id }) => id);
}

export const bookingInput = z.object({ typeKey: z.string().min(1), relationshipId: Id.schema, start: Instant.schema, mode: z.enum(APPOINTMENT_MODES),
  agentId: Id.schema.optional(), opener: z.enum(['self', 'agent', 'manager']).optional(), reason: z.string().trim().max(300).optional(),
  ownerRef: Id.schema.optional(), requestId: Id.schema.optional() });
type Booking = z.output<typeof bookingInput>;

function parse<T>(input: z.ZodType<T>, raw: unknown): T {
  const checked = input.safeParse(raw);
  if (!checked.success) throw refuse('invalid_settings', 'invalid_input');
  return checked.data;
}

async function choose(ctx: CommandContext, plan: Plan, target: Awaited<ReturnType<typeof targetOf>>, start: Instant, options: { agentId?: Id; ignore?: Id; isAgent: boolean }) {
  const date = Instant.inZone(start, TimeZone.utc).date;
  const [slot] = await candidates(ctx, plan, target, { from: LocalDate.addDays(date, -1), to: LocalDate.addDays(date, 1) }, { ...options, start });
  if (!slot) throw refuse('slot_unavailable');
  return { start: slot.start, end: slot.end, busyUntil: slot.busyUntil, zone: slot.zone, agentId: slot.agentId };
}

async function create(ctx: CommandContext, raw: Booking, convened: boolean) {
  const input = parse(bookingInput, raw);
  await lockSchedule(ctx);
  const plan = await planOf(ctx, input.typeKey);
  const opener = convened ? 'agent' : input.opener ?? 'self';
  const target = await targetOf(ctx, plan, input.relationshipId, opener);
  if (opener === 'self') await authorize(ctx, { capability: SELF, subject: target, classes: ['employment'], selfOnly: true });
  if (plan.terms.ownerModule !== 'services' && !convened) throw denied();
  if (plan.terms.ownerModule === 'services' && input.ownerRef) throw refuse('invalid_settings', 'invalid_input');
  if (input.requestId && (opener !== 'agent' || plan.terms.ownerModule !== 'services')) throw denied();
  if (input.requestId) {
    const linked = await deskRequest(ctx, { id: input.requestId });
    if (linked.desk.key !== plan.desk.key || linked.requester.relationshipId !== target.relationshipId) throw missing();
  }
  if (!plan.terms.modes.includes(input.mode)) throw refuse('invalid_mode', 'invalid_input');
  const reason = input.reason || null;
  if ((reason && plan.terms.reason === 'none') || (!reason && plan.terms.reason === 'required')) throw refuse('invalid_reason', 'invalid_input');
  if (plan.terms.assignment === 'named' && !input.agentId) throw refuse('choose_agent', 'invalid_input');
  const organizationId = ctx.organization.id;
  const active = await ctx.tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.organizationId, organizationId),
    eq(appointments.personId, target.personId), eq(appointments.typeKey, plan.key), eq(appointments.state, 'booked'), gt(appointments.start, ctx.clock.now()))).limit(plan.terms.openLimit);
  if (active.length >= plan.terms.openLimit) throw refuse('open_limit');
  const slot = await choose(ctx, plan, target, input.start, { agentId: plan.terms.assignment === 'named' ? input.agentId : undefined, isAgent: opener === 'agent' });
  if (ctx.actor.kind !== 'user') throw denied();
  ctx.expectVersion(0);
  const [row] = await ctx.tx.insert(appointments).values({ ...slot, organizationId, deskId: plan.desk.id, typeKey: plan.key,
    personId: target.personId, relationshipId: target.relationshipId, legalEntityId: target.legalEntityId, mode: input.mode, reason,
    bookedBy: ctx.actor.userId, ownerRef: input.ownerRef, requestId: input.requestId, companyInitiated: convened, state: 'booked', history: [], terms: plan.terms, dataClass: plan.terms.dataClass }).returning();
  const claimIds = await claim(ctx, row!);
  await trackAppointmentRetention(ctx, row!);
  await changed(ctx, row!, 'booked', claimIds);
  return viewOf(row!);
}

export const book = defineCommand('services.bookAppointment', (ctx, input: Booking) => create(ctx, input, false));
export const convene = defineCommand('services.conveneAppointment', (ctx, input: Booking) => create(ctx, input, true));

async function edit(ctx: CommandContext, id: Id) {
  await lockSchedule(ctx);
  const row = await find(ctx, id);
  if (!row) throw missing();
  const access = await accessTo(ctx, row);
  if (!access) throw missing();
  ctx.expectVersion(row.version);
  if (row.state !== 'booked') throw refuse('not_booked');
  return { row, access };
}

async function update(ctx: CommandContext, row: AppointmentRow, values: Partial<typeof appointments.$inferInsert>) {
  const [saved] = await ctx.tx.update(appointments).set({ ...values, version: row.version + 1 }).where(where(ctx, row.id)).returning();
  return saved!;
}

function checkCutoff(ctx: OperationContext, row: AppointmentRow, access: 'agent' | 'self') {
  if (row.start <= ctx.clock.now()) throw refuse('past_appointment');
  if (access === 'self' && Instant.minus(row.start, Duration.minutes(row.terms.cutoffMinutes)) < ctx.clock.now()) throw refuse('cutoff');
}

export const rescheduleInput = z.object({ id: Id.schema, start: Instant.schema, agentId: Id.schema.optional() });
export const reschedule = defineCommand('services.rescheduleAppointment', async (ctx, raw: z.output<typeof rescheduleInput>) => {
  const input = parse(rescheduleInput, raw);
  const { row, access } = await edit(ctx, input.id);
  if (row.companyInitiated && access === 'self') {
    if (row.start <= ctx.clock.now() || input.start <= ctx.clock.now()) throw refuse('past_appointment');
    if (row.rescheduleRequested === input.start) {
      await audit(ctx, 'reschedule_requested', row.id, true);
      return viewOf(row);
    }
    const saved = await update(ctx, row, { rescheduleRequested: input.start });
    await audit(ctx, 'reschedule_requested', row.id, true);
    await notify(ctx, saved, 'reschedule_requested');
    await remind(ctx, saved);
    return viewOf(saved);
  }
  checkCutoff(ctx, row, access);
  const plan: Plan = { key: row.typeKey, terms: row.terms, desk: await findDesk(ctx, row.deskId), audienceVersionId: null };
  const target = await targetOf(ctx, plan, row.relationshipId, access, true);
  const slot = await choose(ctx, plan, target, input.start, { agentId: row.terms.assignment === 'named' ? input.agentId ?? row.agentId : undefined, ignore: row.id, isAgent: access === 'agent' });
  if (row.terms.restricted && access === 'agent' && slot.agentId !== row.agentId) throw denied();
  const released = await release(ctx, row.id);
  const saved = await update(ctx, row, { ...slot, rescheduleRequested: null,
    history: [...row.history, { start: row.start, agentId: row.agentId, changedAt: ctx.clock.now() }] });
  const claimed = await claim(ctx, saved);
  await trackAppointmentRetention(ctx, saved);
  await changed(ctx, saved, 'changed', [...released, ...claimed]);
  return viewOf(saved, access === 'agent');
});

async function cancelRow(ctx: CommandContext, row: AppointmentRow, reason: string | null) {
  const released = await release(ctx, row.id);
  const saved = await update(ctx, row, { state: 'cancelled', cancellationReason: reason, cancelledBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, rescheduleRequested: null });
  await changed(ctx, saved, 'cancelled', released);
  return saved;
}

export const cancelInput = z.object({ id: Id.schema, reason: z.string().trim().min(1).max(300).optional() });
export const cancelAppointment = defineCommand('services.cancelAppointment', async (ctx, raw: z.output<typeof cancelInput>) => {
  const input = parse(cancelInput, raw);
  const { row, access } = await edit(ctx, input.id);
  if (row.companyInitiated && access === 'self') throw refuse('company_initiated');
  checkCutoff(ctx, row, access);
  return viewOf(await cancelRow(ctx, row, row.terms.ownerModule === 'services' ? input.reason ?? null : null));
});

export const outcomeInput = z.object({ id: Id.schema, state: z.enum(['completed', 'no_show']), note: z.string().trim().max(1000).optional() });
export const recordOutcome = defineCommand('services.recordAppointmentOutcome', async (ctx, raw: z.output<typeof outcomeInput>) => {
  const input = parse(outcomeInput, raw);
  const { row, access } = await edit(ctx, input.id);
  if (access !== 'agent') throw denied();
  if (row.end > ctx.clock.now()) throw refuse('not_elapsed');
  if (input.note && row.terms.ownerModule !== 'services') throw refuse('invalid_reason', 'invalid_input');
  if (input.note && row.requestId) await addNote(ctx, { id: row.requestId, body: input.note });
  const saved = await update(ctx, row, { state: input.state, outcomeNote: row.requestId ? null : input.note || null, rescheduleRequested: null });
  await changed(ctx, saved, input.state === 'completed' ? 'completed' : 'noShow');
  return viewOf(saved, true);
});

export async function cancelAfterRelationship(ctx: CommandContext, relationshipId: Id, effectiveOn?: LocalDate) {
  await lockSchedule(ctx);
  const rows = await ctx.tx.select().from(appointments).where(and(eq(appointments.organizationId, ctx.organization.id),
    eq(appointments.relationshipId, relationshipId), eq(appointments.state, 'booked'), gte(appointments.start, ctx.clock.now())));
  if (effectiveOn) {
    const current = await people(ctx).employment(ctx, { relationshipId });
    if (current && (!current.end || current.end > effectiveOn)) return;
  }
  for (const row of rows) {
    if (effectiveOn && Instant.inZone(row.start, row.zone).date <= effectiveOn) continue;
    await cancelRow(ctx, row, null);
  }
}
