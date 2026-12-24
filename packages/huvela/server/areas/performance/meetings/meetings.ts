/**
 * What the two participants write about a series: Meetings planned on a date (with an optional time
 * and zone), their agenda (either participant adds; the one who added an item edits or removes it;
 * either marks it done), Shared Notes, each participant's own Author Note, the Meeting's state
 * (marking it held plans the next by cadence) and the series' action items with an owner and a due
 * date. A manager writing for a report without a user account marks the Meeting "recorded by the
 * manager".
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, count, eq, gt } from 'drizzle-orm';
import { linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { PERFORMANCE_PARTICIPATE, requirePermission } from '../templates/common';
import { type ReachedSeries, reachForWrite } from './access';
import { ITEM_LIMIT, NOTE_LIMIT, type SeriesRow, authorNoteKind, meetingKind, notFound, refuse, seriesSubject, textOf } from './common';
import {
  ACTION_ITEM_STATES, AGENDA_REFERENCE_KINDS, type ActionItemState, type AgendaReferenceKind, MEETING_STATES, type MeetingState, canMoveMeeting, nextMeetingOn,
} from './domain/series';
import { performanceActionItem, performanceAgendaItem, performanceAuthorNote, performanceMeeting } from './schema';

type MeetingRow = typeof performanceMeeting.$inferSelect;

const m = performanceMeeting;

function dateOf(value: unknown, field: string): LocalDate {
  if (typeof value === 'string' && LocalDate.is(value)) return value;
  throw refuse('invalid_input', 'meetings.date_required', [field]);
}

function timeOf(value: unknown): LocalTime | null {
  if (value === undefined || value === null || value === '') return null;
  try {
    return LocalTime.parse(String(value));
  }
  catch {
    throw refuse('invalid_input', 'meetings.invalid_time', ['time']);
  }
}

function zoneOf(value: unknown): TimeZone | null {
  if (value === undefined || value === null || value === '') return null;
  try {
    return TimeZone.parse(String(value));
  }
  catch {
    throw refuse('invalid_input', 'meetings.invalid_zone', ['timeZone']);
  }
}

/**
 * Whether what the actor writes now is "recorded by the manager": the manager side of a manager
 * or skip-level series writing for a report who has no user account.
 */
async function recordedByManager(ctx: CommandContext, reached: ReachedSeries & { side: 'a' | 'b' }): Promise<boolean> {
  if (reached.side !== 'a' || (reached.row.kind !== 'manager_report' && reached.row.kind !== 'skip_level')) return false;
  return (await linkedUserOf(ctx, reached.row.personBId)) === null;
}

async function insertMeeting(ctx: CommandContext, series: SeriesRow, input: { on: LocalDate; time: LocalTime | null; zone: TimeZone | null; recordedByManager: boolean }, reason?: string): Promise<MeetingRow> {
  const id = newId();
  const [row] = await ctx.tx.insert(m).values({
    id,
    organizationId: ctx.organization.id,
    seriesId: series.id,
    scheduledOn: input.on,
    scheduledAt: input.time,
    timeZone: input.zone,
    recordedByManager: input.recordedByManager,
    updatedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.meeting.planned',
    subject: seriesSubject(series),
    ...(reason ? { reason } : {}),
    changes: [{ table: m, id, fields: [m.scheduledOn, m.scheduledAt, m.timeZone] }],
  });
  return row!;
}

export interface PlanMeetingInput {
  readonly seriesId: Id;
  readonly on: LocalDate;
  readonly time?: LocalTime | null;
  readonly timeZone?: TimeZone | null;
  readonly agendaTopics?: readonly string[];
}

export interface MeetingChanged {
  readonly id: Id;
  readonly seriesId: Id;
  readonly state: MeetingState;
  readonly version: number;
}

const meetingChanged = (row: MeetingRow): MeetingChanged => ({ id: row.id, seriesId: row.seriesId, state: row.state, version: row.version });

/** Either participant plans a Meeting of an active series on a date, with an optional time in a zone. */
export const planMeeting = defineCommand('performance.planMeeting', async (ctx, input: PlanMeetingInput): Promise<MeetingChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const on = dateOf(input.on, 'on');
  const time = timeOf(input.time);
  const zone = zoneOf(input.timeZone);
  if (time !== null && zone === null) throw refuse('invalid_input', 'meetings.zone_required', ['timeZone']);
  const reached = await reachForWrite(ctx, input.seriesId);
  const row = await insertMeeting(ctx, reached.row, { on, time, zone, recordedByManager: await recordedByManager(ctx, reached) });
  if (input.agendaTopics && input.agendaTopics.length > 20) throw refuse('invalid_input', 'meetings.text_too_long', ['agendaTopics']);
  for (const text of input.agendaTopics ?? []) await saveAgendaItem(ctx, { meetingId: row.id, text });
  return meetingChanged(row);
});

/** A Meeting and its series, locked, for a write by a participant. */
async function meetingForWrite(ctx: CommandContext, meetingId: Id, options: { states?: readonly SeriesRow['state'][] } = {}) {
  const [found] = await ctx.tx.select({ seriesId: m.seriesId }).from(m).where(and(eq(m.organizationId, ctx.organization.id), eq(m.id, meetingId)));
  if (!found) throw notFound('performance_meeting');
  const reached = await reachForWrite(ctx, found.seriesId, options.states ? { states: options.states } : {});
  const [meeting] = await ctx.tx.select().from(m).where(and(eq(m.organizationId, ctx.organization.id), eq(m.id, meetingId))).for('update');
  if (!meeting) throw notFound('performance_meeting');
  return { reached, meeting };
}

export interface AgendaItemInput {
  readonly meetingId: Id;
  /** Absent: a new item. */
  readonly itemId?: Id | null;
  readonly text?: string | null;
  readonly reference?: { readonly kind: AgendaReferenceKind; readonly id: Id } | null;
  readonly done?: boolean | null;
  /** Removes the item (its author only). */
  readonly remove?: boolean | null;
}

/**
 * Adds, edits, ticks or removes an agenda item of a planned or held Meeting. Either participant
 * adds and ticks; only the one who added an item edits or removes it. A reference names a goal,
 * a Feedback, a review or a Development Action, shown only to a viewer who may read it.
 */
export const saveAgendaItem = defineCommand('performance.saveAgendaItem', async (ctx, input: AgendaItemInput): Promise<{ readonly id: Id; readonly removed: boolean }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const { reached, meeting } = await meetingForWrite(ctx, input.meetingId);
  if (meeting.state === 'cancelled' || meeting.state === 'skipped') throw refuse('domain_rule_violated', 'meetings.meeting_closed');
  const a = performanceAgendaItem;
  const reference = input.reference ?? null;
  if (reference && !(AGENDA_REFERENCE_KINDS as readonly string[]).includes(reference.kind)) throw refuse('invalid_input', 'meetings.unknown_reference', ['reference', 'kind']);
  const subject = seriesSubject(reached.row);
  const now = ctx.clock.now();
  if (!input.itemId) {
    const text = textOf(input.text, 'text', ITEM_LIMIT, { required: true })!;
    const [{ total } = { total: 0 }] = await ctx.tx.select({ total: count() }).from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.meetingId, meeting.id)));
    const id = newId();
    await ctx.tx.insert(a).values({
      id,
      organizationId: ctx.organization.id,
      meetingId: meeting.id,
      addedByPersonId: reached.actorPersonId,
      text,
      referenceKind: reference?.kind ?? null,
      referenceId: reference?.id ?? null,
      done: input.done === true,
      position: Number(total),
      updatedAt: now,
    });
    await recordAuditEvent(ctx, { action: 'performance.agenda_item.added', subject, changes: [{ table: a, id, fields: [a.text, a.referenceKind, a.referenceId] }] });
    return { id, removed: false };
  }
  const [item] = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.id, input.itemId), eq(a.meetingId, meeting.id)));
  if (!item) throw notFound('performance_agenda_item');
  const mine = item.addedByPersonId === reached.actorPersonId;
  if (input.remove) {
    if (!mine) throw refuse('no_access', 'meetings.agenda_item_not_yours');
    await ctx.tx.delete(a).where(eq(a.id, item.id));
    await recordAuditEvent(ctx, { action: 'performance.agenda_item.removed', subject, changes: [{ table: a, id: item.id, fields: [a.text] }] });
    return { id: item.id, removed: true };
  }
  const text = input.text === undefined || input.text === null ? item.text : textOf(input.text, 'text', ITEM_LIMIT, { required: true })!;
  if ((text !== item.text || input.reference !== undefined) && !mine) throw refuse('no_access', 'meetings.agenda_item_not_yours');
  const done = typeof input.done === 'boolean' ? input.done : item.done;
  await ctx.tx.update(a).set({
    text,
    ...(input.reference !== undefined ? { referenceKind: reference?.kind ?? null, referenceId: reference?.id ?? null } : {}),
    done,
    updatedAt: now,
  }).where(eq(a.id, item.id));
  await recordAuditEvent(ctx, { action: 'performance.agenda_item.changed', subject, changes: [{ table: a, id: item.id, fields: [a.text, { column: a.done, from: item.done, to: done }] }] });
  return { id: item.id, removed: false };
});

/** Either participant writes the Meeting's Shared Notes (send the Meeting's version). */
export const saveSharedNotes = defineCommand('performance.saveSharedNotes', async (ctx, input: { meetingId: Id; notes: string | null }): Promise<MeetingChanged> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const notes = textOf(input.notes, 'notes', NOTE_LIMIT);
  const { reached, meeting } = await meetingForWrite(ctx, input.meetingId);
  ctx.expectVersion(meeting.version);
  if (meeting.state === 'cancelled') throw refuse('domain_rule_violated', 'meetings.meeting_closed');
  const byManager = meeting.recordedByManager || await recordedByManager(ctx, reached);
  const [updated] = await ctx.tx.update(m)
    .set({ sharedNotes: notes, recordedByManager: byManager, updatedAt: ctx.clock.now(), version: meeting.version + 1 })
    .where(eq(m.id, meeting.id))
    .returning();
  await recordAuditEvent(ctx, { action: 'performance.meeting.notes_saved', subject: seriesSubject(reached.row), changes: [{ table: m, id: meeting.id, fields: [m.sharedNotes] }] });
  return meetingChanged(updated!);
});

/**
 * A participant's own Author Note on a Meeting: readable in the product only by its author (ADR
 * 0104), stored with the other participant's id so a privacy request or a Legal Hold can find it.
 * The report may keep writing on an ended series; an empty body removes the note.
 */
export const saveAuthorNote = defineCommand('performance.saveAuthorNote', async (ctx, input: { meetingId: Id; body: string | null }): Promise<{ readonly id: Id | null; readonly version: number }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const body = textOf(input.body, 'body', NOTE_LIMIT);
  const { reached, meeting } = await meetingForWrite(ctx, input.meetingId, { states: ['active', 'ended'] });
  const authorPersonId = reached.actorPersonId;
  const aboutPersonId = reached.side === 'a' ? reached.row.personBId : reached.row.personAId;
  const n = performanceAuthorNote;
  const [existing] = await ctx.tx.select().from(n)
    .where(and(eq(n.organizationId, ctx.organization.id), eq(n.meetingId, meeting.id), eq(n.authorPersonId, authorPersonId)))
    .for('update');
  if (existing) ctx.expectVersion(existing.version);
  else ctx.expectVersion(0);
  const subject = { kind: authorNoteKind, id: existing?.id ?? meeting.id, personId: authorPersonId };
  if (body === null) {
    if (!existing) throw refuse('invalid_input', 'meetings.text_required', ['body']);
    await ctx.tx.delete(n).where(eq(n.id, existing.id));
    await recordAuditEvent(ctx, { action: 'performance.author_note.removed', subject, changes: [{ table: n, id: existing.id, fields: [n.body] }] });
    return { id: null, version: 0 };
  }
  if (existing) {
    await ctx.tx.update(n).set({ body, updatedAt: ctx.clock.now(), version: existing.version + 1 }).where(eq(n.id, existing.id));
    await recordAuditEvent(ctx, { action: 'performance.author_note.saved', subject, changes: [{ table: n, id: existing.id, fields: [n.body] }] });
    return { id: existing.id, version: existing.version + 1 };
  }
  const id = newId();
  await ctx.tx.insert(n).values({ id, organizationId: ctx.organization.id, meetingId: meeting.id, authorPersonId, aboutPersonId, body, updatedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, { action: 'performance.author_note.saved', subject: { ...subject, id }, changes: [{ table: n, id, fields: [n.body] }] });
  return { id, version: 1 };
});

/**
 * Moves a Meeting `planned → held | skipped | cancelled` (or back to planned from skipped or
 * cancelled). Marking it held plans the next Meeting by the series' cadence, unless a later one is
 * already planned.
 */
export const setMeetingState = defineCommand('performance.setMeetingState', async (ctx, input: { meetingId: Id; state: MeetingState }): Promise<MeetingChanged & { readonly nextMeetingId: Id | null }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  if (!(MEETING_STATES as readonly string[]).includes(input.state)) throw refuse('invalid_input', 'meetings.unknown_state', ['state']);
  const { reached, meeting } = await meetingForWrite(ctx, input.meetingId);
  ctx.expectVersion(meeting.version);
  if (!canMoveMeeting(meeting.state, input.state)) throw refuse('domain_rule_violated', 'meetings.state_change', ['state'], { from: meeting.state, to: input.state });
  const [updated] = await ctx.tx.update(m)
    .set({ state: input.state, updatedAt: ctx.clock.now(), version: meeting.version + 1 })
    .where(eq(m.id, meeting.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: `performance.meeting.${input.state === 'planned' ? 'replanned' : input.state}`,
    subject: { ...seriesSubject(reached.row), kind: meetingKind, id: meeting.id },
    changes: [{ table: m, id: meeting.id, fields: [{ column: m.state, from: meeting.state, to: input.state }] }],
  });
  let nextMeetingId: Id | null = null;
  if (input.state === 'held') {
    const next = nextMeetingOn(reached.row.cadence, meeting.scheduledOn);
    const [later] = await ctx.tx.select({ id: m.id }).from(m)
      .where(and(eq(m.organizationId, ctx.organization.id), eq(m.seriesId, reached.row.id), eq(m.state, 'planned'), gt(m.scheduledOn, meeting.scheduledOn)));
    if (next !== null && !later) {
      const planned = await insertMeeting(ctx, reached.row, { on: next, time: meeting.scheduledAt, zone: meeting.timeZone, recordedByManager: false }, 'Planned by the cadence');
      nextMeetingId = planned.id;
    }
  }
  return { ...meetingChanged(updated!), nextMeetingId };
});

export interface ActionItemInput {
  readonly seriesId: Id;
  /** Absent: a new item. */
  readonly itemId?: Id | null;
  readonly text?: string | null;
  /** One of the two participants. */
  readonly ownerPersonId?: Id | null;
  readonly dueOn?: LocalDate | null;
  readonly state?: ActionItemState | null;
  /** The Meeting it was agreed in. */
  readonly meetingId?: Id | null;
}

/**
 * Adds or changes an action item of an active series (send the item's version to change one): text,
 * an owner who is one of the two participants, a due date and `open | done | cancelled`. Items stay
 * on the agenda until closed.
 */
export const saveActionItem = defineCommand('performance.saveActionItem', async (ctx, input: ActionItemInput): Promise<{ readonly id: Id; readonly state: ActionItemState; readonly version: number }> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const reached = await reachForWrite(ctx, input.seriesId);
  const series = reached.row;
  const x = performanceActionItem;
  if (input.state !== undefined && input.state !== null && !(ACTION_ITEM_STATES as readonly string[]).includes(input.state)) throw refuse('invalid_input', 'meetings.unknown_state', ['state']);
  const owner = input.ownerPersonId ?? null;
  if (owner !== null && owner !== series.personAId && owner !== series.personBId) throw refuse('invalid_input', 'meetings.owner_not_participant', ['ownerPersonId']);
  const dueOn = input.dueOn === undefined || input.dueOn === null ? null : dateOf(input.dueOn, 'dueOn');
  const subject = seriesSubject(series);
  const now = ctx.clock.now();
  if (!input.itemId) {
    ctx.expectVersion(0);
    const text = textOf(input.text, 'text', ITEM_LIMIT, { required: true })!;
    let originMeetingId: Id | null = null;
    if (input.meetingId) {
      const [meeting] = await ctx.tx.select({ id: m.id }).from(m).where(and(eq(m.organizationId, ctx.organization.id), eq(m.id, input.meetingId), eq(m.seriesId, series.id)));
      if (!meeting) throw refuse('invalid_input', 'meetings.meeting_of_another_series', ['meetingId']);
      originMeetingId = meeting.id;
    }
    const id = newId();
    const state = input.state ?? 'open';
    await ctx.tx.insert(x).values({ id, organizationId: ctx.organization.id, seriesId: series.id, originMeetingId, text, ownerPersonId: owner ?? reached.actorPersonId, dueOn, state, updatedAt: now });
    await recordAuditEvent(ctx, { action: 'performance.action_item.added', subject, changes: [{ table: x, id, fields: [x.text, x.ownerPersonId, x.dueOn, x.state] }] });
    return { id, state, version: 1 };
  }
  const [item] = await ctx.tx.select().from(x).where(and(eq(x.organizationId, ctx.organization.id), eq(x.id, input.itemId), eq(x.seriesId, series.id))).for('update');
  if (!item) throw notFound('performance_action_item');
  ctx.expectVersion(item.version);
  const text = input.text === undefined || input.text === null ? item.text : textOf(input.text, 'text', ITEM_LIMIT, { required: true })!;
  const state = input.state ?? item.state;
  const [updated] = await ctx.tx.update(x).set({
    text,
    ownerPersonId: owner ?? item.ownerPersonId,
    dueOn: input.dueOn === undefined ? item.dueOn : dueOn,
    state,
    updatedAt: now,
    version: item.version + 1,
  }).where(eq(x.id, item.id)).returning();
  await recordAuditEvent(ctx, { action: 'performance.action_item.changed', subject, changes: [{ table: x, id: item.id, fields: [x.text, x.ownerPersonId, x.dueOn, { column: x.state, from: item.state, to: state }] }] });
  return { id: item.id, state: updated!.state, version: updated!.version };
});

/**
 * A held Meeting with its Shared Notes and an action item, written for the group's demo where the
 * participants are not personas who can sign in (no reach check; audited like any write).
 */
export async function recordPastMeeting(ctx: CommandContext, series: SeriesRow, input: { on: LocalDate; notes: string; item?: { text: string; ownerPersonId: Id; dueOn: LocalDate } }): Promise<Id> {
  const planned = await insertMeeting(ctx, series, { on: input.on, time: null, zone: null, recordedByManager: false });
  await ctx.tx.update(m).set({ state: 'held', sharedNotes: input.notes, version: planned.version + 1 }).where(eq(m.id, planned.id));
  await recordAuditEvent(ctx, { action: 'performance.meeting.held', subject: { ...seriesSubject(series), kind: meetingKind, id: planned.id }, changes: [{ table: m, id: planned.id, fields: [m.state, m.sharedNotes] }] });
  if (input.item) {
    const x = performanceActionItem;
    const id = newId();
    await ctx.tx.insert(x).values({ id, organizationId: ctx.organization.id, seriesId: series.id, originMeetingId: planned.id, text: input.item.text, ownerPersonId: input.item.ownerPersonId, dueOn: input.item.dueOn, updatedAt: ctx.clock.now() });
    await recordAuditEvent(ctx, { action: 'performance.action_item.added', subject: seriesSubject(series), changes: [{ table: x, id, fields: [x.text, x.ownerPersonId, x.dueOn] }] });
  }
  return planned.id;
}
