/**
 * The Processing Registry handlers of 1:1 meetings: what a Person's access request returns of the
 * series they were in (Shared Notes, agenda, action items, handover notes), and the Author Notes:
 * those the Person wrote, and those another participant wrote about them, marked for the privacy
 * officer's review before release (third parties removed there). The erase handlers run only on the
 * disposal path, for one Legal Entity's record. Internal to the group.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { performanceActionItem, performanceAgendaItem, performanceAuthorNote, performanceHandoverNote, performanceMeeting, performanceOneOnOneSeries } from './schema';

const s = performanceOneOnOneSeries;
const m = performanceMeeting;

/** The series a Person was in, with their Meetings, agenda, Shared Notes, action items and handover notes. */
export async function exportOneOnOnes(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const rows = await ctx.tx.select().from(s).where(and(eq(s.organizationId, organizationId), or(eq(s.personAId, personId), eq(s.personBId, personId))));
  const ids = rows.map(row => row.id);
  if (ids.length === 0) return { series: [] };
  const meetings = await ctx.tx.select().from(m).where(and(eq(m.organizationId, organizationId), inArray(m.seriesId, ids)));
  const agenda = meetings.length === 0
    ? []
    : await ctx.tx.select().from(performanceAgendaItem).where(and(eq(performanceAgendaItem.organizationId, organizationId), inArray(performanceAgendaItem.meetingId, meetings.map(row => row.id))));
  const items = await ctx.tx.select().from(performanceActionItem).where(and(eq(performanceActionItem.organizationId, organizationId), inArray(performanceActionItem.seriesId, ids)));
  const handovers = await ctx.tx.select().from(performanceHandoverNote).where(and(eq(performanceHandoverNote.organizationId, organizationId), inArray(performanceHandoverNote.seriesId, ids)));
  return {
    series: rows.map(row => ({
      kind: row.kind,
      cadence: row.cadence,
      state: row.state,
      endReason: row.endReason,
      startedOn: row.startedOn,
      endedOn: row.endedOn,
      meetings: meetings.filter(meeting => meeting.seriesId === row.id).map(meeting => ({
        on: meeting.scheduledOn,
        state: meeting.state,
        sharedNotes: meeting.sharedNotes,
        agenda: agenda.filter(item => item.meetingId === meeting.id).map(item => ({ text: item.text, done: item.done })),
      })),
      actionItems: items.filter(item => item.seriesId === row.id).map(item => ({ text: item.text, dueOn: item.dueOn, state: item.state, yours: item.ownerPersonId === personId })),
      handoverNote: handovers.find(note => note.seriesId === row.id)?.body ?? null,
    })),
  };
}

/** The Author Notes the Person wrote, and those written about them (to be reviewed before release). */
export async function exportAuthorNotes(ctx: OperationContext, personId: Id): Promise<unknown> {
  const n = performanceAuthorNote;
  const rows = await ctx.tx.select({ note: n, on: m.scheduledOn }).from(n)
    .innerJoin(m, and(eq(m.organizationId, n.organizationId), eq(m.id, n.meetingId)))
    .where(and(eq(n.organizationId, ctx.organization.id), or(eq(n.authorPersonId, personId), eq(n.aboutPersonId, personId))));
  return {
    written: rows.filter(row => row.note.authorPersonId === personId).map(row => ({ meetingOn: row.on, body: row.note.body })),
    aboutYou: rows.filter(row => row.note.authorPersonId !== personId).map(row => ({ meetingOn: row.on, body: row.note.body, reviewBeforeRelease: true })),
  };
}

async function seriesIdsOf(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<Id[]> {
  return (await ctx.tx.select({ id: s.id }).from(s)
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.personBId, personId), eq(s.legalEntityId, scope.legalEntityId))))
    .map(row => row.id);
}

/** Deletes the series about a Person under one Legal Entity, with everything in them (the disposal path). */
export async function eraseOneOnOnes(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  const ids = await seriesIdsOf(ctx, personId, scope);
  if (ids.length === 0) return;
  const meetingIds = (await ctx.tx.select({ id: m.id }).from(m).where(and(eq(m.organizationId, organizationId), inArray(m.seriesId, ids)))).map(row => row.id);
  if (meetingIds.length > 0) {
    await ctx.tx.delete(performanceAuthorNote).where(and(eq(performanceAuthorNote.organizationId, organizationId), inArray(performanceAuthorNote.meetingId, meetingIds)));
    await ctx.tx.delete(performanceAgendaItem).where(and(eq(performanceAgendaItem.organizationId, organizationId), inArray(performanceAgendaItem.meetingId, meetingIds)));
  }
  await ctx.tx.delete(performanceActionItem).where(and(eq(performanceActionItem.organizationId, organizationId), inArray(performanceActionItem.seriesId, ids)));
  if (meetingIds.length > 0) await ctx.tx.delete(m).where(and(eq(m.organizationId, organizationId), inArray(m.id, meetingIds)));
  await ctx.tx.delete(performanceHandoverNote).where(and(eq(performanceHandoverNote.organizationId, organizationId), inArray(performanceHandoverNote.seriesId, ids)));
  await ctx.tx.update(s).set({ sharedWithId: null }).where(and(eq(s.organizationId, organizationId), inArray(s.sharedWithId, ids)));
  await ctx.tx.update(s).set({ successorId: null }).where(and(eq(s.organizationId, organizationId), inArray(s.successorId, ids)));
  await ctx.tx.update(s).set({ predecessorId: null }).where(and(eq(s.organizationId, organizationId), inArray(s.predecessorId, ids)));
  await ctx.tx.delete(s).where(and(eq(s.organizationId, organizationId), inArray(s.id, ids)));
}

/** Deletes the Author Notes a Person wrote or that are about them, in the series of one Legal Entity. */
export async function eraseAuthorNotes(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const n = performanceAuthorNote;
  const organizationId = ctx.organization.id;
  const seriesIds = (await ctx.tx.select({ id: s.id }).from(s)
    .where(and(eq(s.organizationId, organizationId), eq(s.legalEntityId, scope.legalEntityId), or(eq(s.personAId, personId), eq(s.personBId, personId)))))
    .map(row => row.id);
  if (seriesIds.length === 0) return;
  const meetingIds = (await ctx.tx.select({ id: m.id }).from(m).where(and(eq(m.organizationId, organizationId), inArray(m.seriesId, seriesIds)))).map(row => row.id);
  if (meetingIds.length === 0) return;
  await ctx.tx.delete(n).where(and(eq(n.organizationId, organizationId), inArray(n.meetingId, meetingIds), or(eq(n.authorPersonId, personId), eq(n.aboutPersonId, personId))));
}
