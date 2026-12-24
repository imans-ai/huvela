import { and, eq, sql } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { declarations, defineItemClock, trackItem } from '../../../kernel/privacy';
import { Instant, TimeZone } from '../../../kernel/time';
import { intranetPublication } from '../publications/schema';
import { type EventRow, type ResponseRow, eventSubject } from './records';
import { intranetEvent, intranetEventOrganiser, intranetEventResponse } from './schema';

const activity = 'intranet.event_participation';
export const eventResponseKind = defineSubjectKind('intranet_event_response');

async function remove(ctx: CommandContext, row: EventRow, response: ResponseRow, keepCounts: boolean) {
  const org = ctx.organization.id;
  await ctx.tx.delete(intranetEventResponse).where(and(eq(intranetEventResponse.organizationId, org), eq(intranetEventResponse.id, response.id)));
  if (keepCounts) {
    await ctx.tx.update(intranetEvent).set({
      retainedGoing: sql`${intranetEvent.retainedGoing} + ${Number(response.state === 'going')}`,
      retainedDeclined: sql`${intranetEvent.retainedDeclined} + ${Number(response.state === 'not_going')}`,
      retainedWaiting: sql`${intranetEvent.retainedWaiting} + ${Number(response.state === 'waitlisted')}`,
    }).where(and(eq(intranetEvent.organizationId, org), eq(intranetEvent.id, row.id)));
  }
  await recordAuditEvent(ctx, { action: 'intranet.event.response_removed', subject: eventSubject(row), changes: [
    { table: intranetEventResponse, id: response.id, fields: [intranetEventResponse.state] },
    ...(keepCounts ? [{ table: intranetEvent, id: row.id, fields: [intranetEvent.retainedGoing, intranetEvent.retainedDeclined, intranetEvent.retainedWaiting] }] : []),
  ] });
}

export const eventResponseClock = defineItemClock({
  key: 'intranet.event_response_retention', activity, itemKind: eventResponseKind, triggers: [{ field: 'endedOn', afterDays: 90 }],
  async dispose(ctx, { item }) {
    const org = ctx.organization.id;
    const scope = and(eq(intranetEventResponse.organizationId, org), eq(intranetEventResponse.id, item.id));
    const [before] = await ctx.tx.select().from(intranetEventResponse).where(scope);
    if (!before) return;
    const [row] = await ctx.tx.select().from(intranetEvent).where(and(eq(intranetEvent.organizationId, org), eq(intranetEvent.id, before.eventId))).for('update');
    const [response] = await ctx.tx.select().from(intranetEventResponse).where(scope);
    if (row && response && row.endsAt <= ctx.clock.now()) await remove(ctx, row, response, true);
  },
});

export async function trackResponse(ctx: CommandContext, row: EventRow, response: ResponseRow) {
  if (!declarations().some(entry => entry.declaration.activity === activity)) return;
  const endedOn = Instant.inZone(row.endsAt, TimeZone.utc).date;
  await trackItem(ctx, { clock: eventResponseClock, item: { kind: eventResponseKind, id: response.id }, personIds: [response.personId], fields: { endedOn } });
}

export const privacy = [{
  activity, purposeKey: 'huvela.intranet.events.privacy', legalBasis: 'legitimate_interest', retention: activity,
  dataClasses: ['intranet_activity', 'internal_content'], tables: [intranetEvent, intranetEventResponse, intranetEventOrganiser],
  async export(ctx, personId) {
    return ctx.tx.select({ id: intranetEvent.publicationId, state: intranetEventResponse.state, prefersNoPhoto: intranetEventResponse.prefersNoPhoto, respondedAt: intranetEventResponse.respondedAt })
      .from(intranetEventResponse).innerJoin(intranetEvent, and(eq(intranetEvent.id, intranetEventResponse.eventId), eq(intranetEvent.organizationId, intranetEventResponse.organizationId)))
      .where(and(eq(intranetEventResponse.organizationId, ctx.organization.id), eq(intranetEventResponse.personId, personId)));
  },
  async erase(ctx, personId) {
    await eraseParticipation(ctx, { personId });
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];

// The privacy declaration's erase callback runs inside a disposal command. Join it so the
// waitlist can be advanced and audited in the same transaction.
const eraseParticipation = defineCommand('intranet.eraseEventParticipation', async (ctx, { personId }: { personId: Id }) => {
  const { promote } = await import('./commands');
  const org = ctx.organization.id;
  const personal = and(eq(intranetEventResponse.organizationId, org), eq(intranetEventResponse.personId, personId));
  const refs = await ctx.tx.select({ eventId: intranetEventResponse.eventId }).from(intranetEventResponse).where(personal).orderBy(intranetEventResponse.eventId);
  for (const { eventId } of refs) {
    const [row] = await ctx.tx.select().from(intranetEvent).where(and(eq(intranetEvent.organizationId, org), eq(intranetEvent.id, eventId))).for('update');
    const [response] = await ctx.tx.select().from(intranetEventResponse).where(and(personal, eq(intranetEventResponse.eventId, eventId)));
    if (!row || !response) continue;
    await remove(ctx, row, response, row.startsAt <= ctx.clock.now());
    if (row.startsAt > ctx.clock.now() && response.state === 'going') await promote(ctx, row);
  }
  const organisers = await ctx.tx.delete(intranetEventOrganiser).where(and(eq(intranetEventOrganiser.organizationId, org), eq(intranetEventOrganiser.personId, personId))).returning();
  for (const row of organisers) {
    await recordAuditEvent(ctx, { action: 'intranet.event.organiser_removed', subject: { kind: 'person', id: personId }, changes: [{ table: intranetEventOrganiser, id: row.id, fields: [intranetEventOrganiser.personId] }] });
  }
  const publications = await ctx.tx.update(intranetPublication).set({ authorPersonId: null }).where(and(eq(intranetPublication.organizationId, org), eq(intranetPublication.kind, 'event'), eq(intranetPublication.authorPersonId, personId))).returning({ id: intranetPublication.id });
  for (const row of publications) {
    await recordAuditEvent(ctx, { action: 'intranet.event.author_removed', subject: { kind: 'person', id: personId }, changes: [{ table: intranetPublication, id: row.id, fields: [intranetPublication.authorPersonId] }] });
  }
});
