import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { addBusinessDays, calendarOfRelationship } from '../../../kernel/calendar';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { personKind } from '../../people';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import type { LocalDate } from '../../../kernel/time';
import { Instant, TimeZone } from '../../../kernel/time';
import { intranetToday, publicationKind } from '../publications/kinds';
import { promote } from './commands';
import { type EventRow, auditEvent, eventSubject, loadEvent, responsesOf } from './records';
import { intranetEvent, intranetEventOrganiser, intranetEventResponse } from './schema';
import { eventReminder, notifyEvent, reminderNotice } from './signals';

export const reconcileWork = defineWorkKind('intranet.eventReconcile', z.object({ personId: Id.schema }));

export async function scheduleReminder(ctx: CommandContext, row: EventRow, organiserId: Id) {
  if (row.reminderDays === 0 || row.rsvp === 'none') return;
  const [relationship] = await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [organiserId] });
  if (!relationship) return;
  const zone = TimeZone.parse(row.zone);
  const { date, time } = Instant.inZone(row.startsAt, zone);
  try {
    const calendar = await calendarOfRelationship(ctx, { relationshipId: relationship.relationshipId, date });
    const previous = await addBusinessDays(ctx, { calendar, from: date, days: -row.reminderDays, dayKind: 'labour' });
    if (previous.status !== 'found') return;
    const due = Instant.fromLocal(previous.date, time, zone);
    if (due <= ctx.clock.now()) return;
    await schedule(ctx, eventReminder, { subject: eventSubject(row), key: `reminder:${row.id}:${row.version}`, due, payload: { id: row.publicationId, forStart: row.startsAt, version: row.version } });
  }
  catch (error) {
    // There is no reliable business-day reminder when the linked work calendar is unavailable.
    if (!(error instanceof HuvelaError && error.code === 'not_found')) throw error;
  }
}

export async function reconcileEventPerson(ctx: CommandContext, personId: Id) {
  if ((await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [personId] })).length > 0) return;
  const org = ctx.organization.id;
  const refs = await ctx.tx.select({ id: intranetEvent.id }).from(intranetEvent)
    .innerJoin(intranetEventResponse, and(eq(intranetEventResponse.organizationId, org), eq(intranetEventResponse.eventId, intranetEvent.id), eq(intranetEventResponse.personId, personId)))
    .where(and(eq(intranetEvent.organizationId, org), gt(intranetEvent.startsAt, ctx.clock.now()))).orderBy(intranetEvent.id);
  for (const { id } of refs) {
    const [row] = await ctx.tx.select().from(intranetEvent).where(and(eq(intranetEvent.organizationId, org), eq(intranetEvent.id, id))).for('update');
    if (!row || row.startsAt <= ctx.clock.now()) continue;
    const prior = (await responsesOf(ctx, row)).find(response => response.personId === personId);
    if (!prior || prior.state === 'cancelled') continue;
    await ctx.tx.update(intranetEventResponse).set({ state: 'cancelled', invited: false, prefersNoPhoto: false }).where(and(eq(intranetEventResponse.organizationId, org), eq(intranetEventResponse.id, prior.id)));
    await recordAuditEvent(ctx, { action: 'intranet.event.leaver_cancelled', subject: eventSubject(row), changes: [{ table: intranetEventResponse, id: prior.id, fields: [intranetEventResponse.state] }] });
    if (prior.state === 'going') await promote(ctx, row);
  }
  const hosts = await ctx.tx.select({ id: intranetEventOrganiser.id, publicationId: intranetEvent.publicationId }).from(intranetEventOrganiser)
    .innerJoin(intranetEvent, and(eq(intranetEvent.organizationId, org), eq(intranetEvent.id, intranetEventOrganiser.eventId), gt(intranetEvent.startsAt, ctx.clock.now())))
    .where(and(eq(intranetEventOrganiser.organizationId, org), eq(intranetEventOrganiser.personId, personId)));
  for (const { id, publicationId } of hosts) {
    await ctx.tx.delete(intranetEventOrganiser).where(and(eq(intranetEventOrganiser.organizationId, org), eq(intranetEventOrganiser.id, id)));
    await recordAuditEvent(ctx, { action: 'intranet.event.organiser_left', subject: { kind: publicationKind, id: publicationId }, changes: [{ table: intranetEventOrganiser, id, fields: [intranetEventOrganiser.personId] }] });
  }
}

export async function onEventPersonChanged(ctx: CommandContext, input: { personId: Id; effectiveDate: LocalDate }) {
  if (input.effectiveDate > intranetToday(ctx)) {
    await schedule(ctx, reconcileWork, { subject: { kind: personKind, id: input.personId }, key: `event-reconcile:${input.personId}:${input.effectiveDate}`, due: Instant.startOfDay(input.effectiveDate, TimeZone.utc), payload: { personId: input.personId } });
    return;
  }
  await reconcileEventPerson(ctx, input.personId);
}

export async function sendEventReminder(ctx: CommandContext, payload: { id: Id; forStart: string; version: number }) {
  const { row } = await loadEvent(ctx, payload.id, true);
  if (row.version !== payload.version || row.startsAt !== payload.forStart || row.startsAt <= ctx.clock.now() || !['scheduled', 'postponed'].includes(row.status)) return;
  const going = (await responsesOf(ctx, row)).filter(response => response.state === 'going');
  await notifyEvent(ctx, row, reminderNotice, going.map(response => response.personId), `reminder:${row.version}`);
  await auditEvent(ctx, row, 'reminded');
}
