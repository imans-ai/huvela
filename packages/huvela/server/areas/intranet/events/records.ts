import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import { notFound } from '../publications/errors';
import { INTRANET_VIEW, publicationKind } from '../publications/kinds';
import { intranetPublication } from '../publications/schema';
import { type Subject, canSee, readerOf } from '../publications/visibility';
import { intranetEvent, intranetEventOrganiser, intranetEventResponse } from './schema';
import { refuseEvent } from './domain';

export type EventRow = typeof intranetEvent.$inferSelect;
export type ResponseRow = typeof intranetEventResponse.$inferSelect;
export const eventSubject = (row: EventRow) => ({ kind: publicationKind, id: row.publicationId });
export const eventPage = (id: string) => `/huvela/events/${id}`;

export async function loadEvent(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(intranetEvent).where(and(eq(intranetEvent.organizationId, ctx.organization.id), eq(intranetEvent.publicationId, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound('publication');
  const [publication] = await ctx.tx.select().from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  if (!publication) throw notFound('publication');
  return { row, publication };
}

export async function visibleEvent(ctx: OperationContext, id: Id, lock = false) {
  const reader = await readerOf(ctx);
  const found = await loadEvent(ctx, id, lock);
  if (!ctx.can(INTRANET_VIEW) || !await seesEvent(ctx, reader, found.publication)) throw notFound('publication');
  return { ...found, reader };
}

export async function seesEvent(ctx: OperationContext, subject: Subject, publication: typeof intranetPublication.$inferSelect) {
  return subject.viewer.stage === 'worker' && (await canSee(ctx, subject, publication)).visible;
}

export function responsesOf(ctx: OperationContext, row: EventRow) {
  return ctx.tx.select().from(intranetEventResponse)
    .where(and(eq(intranetEventResponse.organizationId, ctx.organization.id), eq(intranetEventResponse.eventId, row.id)))
    .orderBy(asc(intranetEventResponse.queueOrder), asc(intranetEventResponse.id));
}

export async function isOrganiser(ctx: OperationContext, row: EventRow, personId: Id | null): Promise<boolean> {
  if (!personId) return false;
  const [record] = await ctx.tx.select({ id: intranetEventOrganiser.id }).from(intranetEventOrganiser)
    .where(and(eq(intranetEventOrganiser.organizationId, ctx.organization.id), eq(intranetEventOrganiser.eventId, row.id), eq(intranetEventOrganiser.personId, personId)));
  return Boolean(record);
}

export function mayRespond(row: EventRow, subject: Subject, own?: ResponseRow) {
  if (!subject.personId || !['scheduled', 'postponed'].includes(row.status) || !Instant.isBefore(subject.now, row.startsAt)) return false;
  return row.rsvp === 'open' || (row.rsvp === 'invite' && Boolean(own?.invited));
}

export function countsOf(row: EventRow, responses: readonly ResponseRow[]) {
  return {
    going: row.retainedGoing + responses.filter(item => item.state === 'going').length,
    notGoing: row.retainedDeclined + responses.filter(item => item.state === 'not_going').length,
    waitlisted: row.retainedWaiting + responses.filter(item => item.state === 'waitlisted').length,
  };
}

export function requireUpcoming(ctx: OperationContext, row: EventRow) {
  if (row.status === 'held' || row.status === 'cancelled' || !Instant.isBefore(ctx.clock.now(), row.startsAt)) throw refuseEvent('domain_rule_violated', 'event_closed');
}

export async function auditEvent(ctx: CommandContext, row: EventRow, action: string) {
  await recordAuditEvent(ctx, { action: `intranet.event.${action}`, subject: eventSubject(row), changes: [{ table: intranetEvent, id: row.id, fields: [intranetEvent.status, intranetEvent.version] }] });
}
