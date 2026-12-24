/**
 * Check-ins: a conversation at a milestone of an onboarding, with
 * notes from both sides and attention points. No score; not a performance rating; nothing reads it
 * as one.
 *
 * - `holdCheckIn(ctx, { checkInId, notes, attentionPoints })`: the manager (or HR) records that it
 *   was held, with their notes and the attention points raised (a topic of the Catalog
 *   `journeys.attention_topic`, a note, a follow-up day); the newcomer writes their own notes on the
 *   same Check-in (before or after it is held) and raises no attention points. Holding it completes
 *   the item `journeys.check_in` and publishes `journeys.checkIn.held.v1`.
 * - `skipCheckIn(ctx, { checkInId, reason, note? })`: the manager or HR records why it did not
 *   happen; the item is then done as well (an optional milestone may be skipped; a required one
 *   is skipped with its reason on the record).
 *
 * Notes are `performance` data: the newcomer and their manager write and read them; HR reads them
 * through a Grant carrying `performance`; the buddy never does. The screen says not to record
 * health information.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { primaryReference } from '../engine/domain/model';
import type { JourneyRow } from '../engine/journeys';
import { JOURNEYS_MANAGE, journeysToday } from '../engine/kinds';
import { onboardingJourney } from './briefs';
import { attentionTopic } from './catalogs';
import { type SkipReason, SKIP_REASONS, checkInDue } from './domain/model';
import { checkInHeld, milestoneReached } from './events';
import { ACTIONS, checkInKind, noPermission, notFound, refuse } from './kinds';
import { journeysAttentionPoint, journeysCheckIn } from './schema';
import { type Standing, standingOn, subjectOf } from './standing';
import { completeItemFor } from './tasks';
import { checkInDueWork } from './work';

export type CheckInRow = typeof journeysCheckIn.$inferSelect;

const NOTES_MAX = 4000;
const POINTS_MAX = 20;

export const auditSubject = (row: CheckInRow) => ({
  kind: checkInKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

const ofOrganization = (ctx: OperationContext) => eq(journeysCheckIn.organizationId, ctx.organization.id);

export async function findCheckIn(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CheckInRow> {
  const query = ctx.tx.select().from(journeysCheckIn).where(and(ofOrganization(ctx), eq(journeysCheckIn.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journeys_check_in');
  return row;
}

export async function checkInsOfJourney(ctx: OperationContext, journeyId: Id): Promise<CheckInRow[]> {
  return ctx.tx.select().from(journeysCheckIn).where(and(ofOrganization(ctx), eq(journeysCheckIn.journeyId, journeyId))).orderBy(journeysCheckIn.milestone);
}

/** The day a Check-in is due on its Journey: the milestone counted from the start date as it stands now. */
export const dueOf = (journey: JourneyRow, milestone: number): LocalDate | null => {
  const start = journey.referenceDates[primaryReference(journey.kind)];
  return start ? checkInDue(start, milestone) : null;
};

/**
 * Schedules a Check-in of a milestone for a Journey, or returns the one it has (the Journey Action
 * starts it; idempotent), with its milestone due work.
 */
export async function scheduleCheckIn(ctx: CommandContext, journey: JourneyRow, milestone: number): Promise<CheckInRow> {
  const [existing] = await ctx.tx.select().from(journeysCheckIn)
    .where(and(ofOrganization(ctx), eq(journeysCheckIn.journeyId, journey.id), eq(journeysCheckIn.milestone, milestone)));
  if (existing) return existing;
  const id = newId();
  const [row] = await ctx.tx.insert(journeysCheckIn).values({ id, organizationId: ctx.organization.id, journeyId: journey.id, ...subjectOf(journey), milestone }).returning();
  await scheduleMilestone(ctx, journey, row!);
  await recordAuditEvent(ctx, {
    action: 'journeys.check_in.scheduled',
    subject: auditSubject(row!),
    changes: [{ table: journeysCheckIn, id, fields: [journeysCheckIn.milestone, { column: journeysCheckIn.state, to: 'scheduled' }] }],
  });
  return row!;
}

/** Schedules (or moves) the milestone day's due work of a Check-in. */
export async function scheduleMilestone(ctx: CommandContext, journey: JourneyRow, row: CheckInRow): Promise<void> {
  const due = dueOf(journey, row.milestone);
  if (!due || row.milestoneReachedAt) return;
  await schedule(ctx, checkInDueWork, {
    subject: { kind: checkInKind, id: row.id },
    key: `check-in-due:${row.id}`,
    due: { date: due, timeZone: TimeZone.utc },
    payload: { checkInId: row.id },
  });
}

/** The milestone day came (due work): publishes the milestone once, or moves the work when the start moved. */
export async function onCheckInDue(ctx: CommandContext, checkInId: Id): Promise<void> {
  const row = await findCheckIn(ctx, checkInId, { lock: true }).catch(() => null);
  if (!row || row.milestoneReachedAt) return;
  const journey = await onboardingJourney(ctx, row.journeyId).catch(() => null);
  if (!journey || journey.state === 'cancelled' || journey.state === 'cancelling') return;
  const due = dueOf(journey, row.milestone);
  const today = journeysToday(ctx);
  if (!due) return;
  if (LocalDate.compare(due, today) > 0) {
    await scheduleMilestone(ctx, journey, row);
    return;
  }
  const now = ctx.clock.now();
  await ctx.tx.update(journeysCheckIn).set({ milestoneReachedAt: now }).where(and(ofOrganization(ctx), eq(journeysCheckIn.id, row.id)));
  await publish(ctx, milestoneReached, {
    subject: { kind: checkInKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { journeyId: row.journeyId, relationshipId: row.relationshipId, milestone: row.milestone, on: due },
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.check_in.milestone_reached',
    subject: auditSubject(row),
    changes: [{ table: journeysCheckIn, id: row.id, fields: [{ column: journeysCheckIn.milestoneReachedAt, to: now }] }],
  });
}

/** A writer of a Check-in: the subject (their own notes), the manager, or HR with `performance`. */
async function writerOf(ctx: OperationContext, journey: JourneyRow): Promise<Standing> {
  const standing = await standingOn(ctx, journey, { capability: JOURNEYS_MANAGE, classes: ['performance'] });
  if (standing.subject || standing.manager || standing.hr) return standing;
  if (standing.buddy) throw refuse('no_access', 'check_in_not_yours');
  throw noPermission(JOURNEYS_MANAGE);
}

export interface AttentionPointInput {
  readonly topic: string;
  readonly note: string;
  readonly followUpOn?: LocalDate | null;
}

export interface HoldCheckInInput {
  readonly checkInId: Id;
  readonly notes: string | null;
  readonly attentionPoints?: readonly AttentionPointInput[];
  /** The day it was held; today when left out. */
  readonly heldOn?: LocalDate | null;
}

export interface CheckInChanged {
  readonly checkInId: Id;
  readonly state: CheckInRow['state'];
  readonly version: number;
}

async function checkPoints(ctx: OperationContext, row: CheckInRow, points: readonly AttentionPointInput[], today: LocalDate): Promise<AttentionPointInput[]> {
  if (points.length > POINTS_MAX) throw refuse('invalid_input', 'attention_too_many', ['attentionPoints']);
  if (points.length === 0) return [];
  const topics = new Set((await catalogItems(ctx, { kind: attentionTopic.key, legalEntityId: row.legalEntityId })).items.map(item => item.code));
  return points.map((point, index) => {
    const note = point.note.trim();
    if (!topics.has(point.topic)) throw refuse('invalid_input', 'attention_topic', ['attentionPoints', index, 'topic']);
    if (!note || note.length > 1000) throw refuse('invalid_input', 'attention_note', ['attentionPoints', index, 'note']);
    const followUpOn = point.followUpOn ?? null;
    if (followUpOn !== null && (!LocalDate.is(followUpOn) || LocalDate.compare(followUpOn, today) < 0)) throw refuse('invalid_input', 'attention_follow_up', ['attentionPoints', index, 'followUpOn']);
    return { topic: point.topic, note, followUpOn };
  });
}

/**
 * Holds a Check-in, for the commands and the demo: the writer's side is told by `as` (the subject
 * writes their notes only; the manager or HR also holds it and raises attention points).
 */
export async function holdAs(ctx: CommandContext, input: { row: CheckInRow; journey: JourneyRow; as: 'subject' | 'manager'; notes: string | null; attentionPoints: readonly AttentionPointInput[]; heldOn: LocalDate | null }): Promise<CheckInRow> {
  const { row, journey } = input;
  if (journey.state !== 'open') throw refuse('domain_rule_violated', 'journey_not_open');
  const today = journeysToday(ctx);
  const notes = input.notes?.trim() || null;
  if (notes !== null && notes.length > NOTES_MAX) throw refuse('invalid_input', 'notes_too_long', ['notes']);
  if (input.as === 'subject') {
    if (input.attentionPoints.length > 0) throw refuse('no_access', 'attention_by_manager', ['attentionPoints']);
    if (row.state === 'skipped') throw refuse('domain_rule_violated', 'check_in_skipped');
    const [after] = await ctx.tx.update(journeysCheckIn).set({ newcomerNotes: notes, version: row.version + 1 }).where(and(ofOrganization(ctx), eq(journeysCheckIn.id, row.id))).returning();
    await recordAuditEvent(ctx, { action: 'journeys.check_in.notes_written', subject: auditSubject(row), changes: [{ table: journeysCheckIn, id: row.id, fields: [journeysCheckIn.newcomerNotes] }] });
    return after!;
  }
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', row.state === 'held' ? 'check_in_held' : 'check_in_skipped');
  const heldOn = input.heldOn ?? today;
  const start = journey.referenceDates[primaryReference(journey.kind)];
  if (!LocalDate.is(heldOn) || LocalDate.compare(heldOn, today) > 0 || (start && LocalDate.compare(heldOn, start) < 0)) throw refuse('invalid_input', 'held_on', ['heldOn']);
  const points = await checkPoints(ctx, row, input.attentionPoints, today);
  const [after] = await ctx.tx.update(journeysCheckIn).set({
    state: 'held', heldOn, heldBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, managerNotes: notes, version: row.version + 1,
  }).where(and(ofOrganization(ctx), eq(journeysCheckIn.id, row.id))).returning();
  const pointIds: Id[] = [];
  for (const point of points) {
    const [inserted] = await ctx.tx.insert(journeysAttentionPoint).values({
      organizationId: ctx.organization.id, checkInId: row.id, topic: point.topic, note: point.note, followUpOn: point.followUpOn ?? null,
    }).returning({ id: journeysAttentionPoint.id });
    pointIds.push(inserted!.id);
  }
  await publish(ctx, checkInHeld, {
    subject: { kind: checkInKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { journeyId: row.journeyId, checkInId: row.id, relationshipId: row.relationshipId, milestone: row.milestone, heldOn },
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.check_in.held',
    subject: auditSubject(row),
    changes: [
      { table: journeysCheckIn, id: row.id, fields: [{ column: journeysCheckIn.state, from: 'scheduled', to: 'held' }, journeysCheckIn.heldOn, journeysCheckIn.managerNotes] },
      ...pointIds.map(id => ({ table: journeysAttentionPoint, id, fields: [journeysAttentionPoint.topic, journeysAttentionPoint.note] })),
    ],
  });
  await completeItemFor(ctx, journey, ACTIONS.checkIn, row.id);
  return after!;
}

export const holdCheckIn = defineCommand('journeys.holdCheckIn', async (ctx, input: HoldCheckInInput): Promise<CheckInChanged> => {
  const row = await findCheckIn(ctx, input.checkInId, { lock: true });
  const journey = await onboardingJourney(ctx, row.journeyId);
  const standing = await writerOf(ctx, journey);
  ctx.expectVersion(row.version);
  const after = await holdAs(ctx, {
    row, journey, as: standing.subject ? 'subject' : 'manager', notes: input.notes, attentionPoints: input.attentionPoints ?? [], heldOn: input.heldOn ?? null,
  });
  return { checkInId: after.id, state: after.state, version: after.version };
});

export interface SkipCheckInInput {
  readonly checkInId: Id;
  readonly reason: SkipReason;
  readonly note?: string | null;
}

export const skipCheckIn = defineCommand('journeys.skipCheckIn', async (ctx, input: SkipCheckInInput): Promise<CheckInChanged> => {
  const row = await findCheckIn(ctx, input.checkInId, { lock: true });
  const journey = await onboardingJourney(ctx, row.journeyId, { running: true });
  const standing = await writerOf(ctx, journey);
  if (standing.subject) throw refuse('no_access', 'skip_by_manager');
  ctx.expectVersion(row.version);
  if (!(SKIP_REASONS as readonly string[]).includes(input.reason)) throw refuse('invalid_input', 'skip_reason', ['reason']);
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', row.state === 'held' ? 'check_in_held' : 'check_in_skipped');
  const note = input.note?.trim() || null;
  if (note !== null && note.length > 1000) throw refuse('invalid_input', 'notes_too_long', ['note']);
  const [after] = await ctx.tx.update(journeysCheckIn).set({ state: 'skipped', skipReason: input.reason, skipNote: note, version: row.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysCheckIn.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.check_in.skipped',
    subject: auditSubject(row),
    changes: [{ table: journeysCheckIn, id: row.id, fields: [{ column: journeysCheckIn.state, from: 'scheduled', to: 'skipped' }, journeysCheckIn.skipReason] }],
  });
  await completeItemFor(ctx, journey, ACTIONS.checkIn, row.id);
  return { checkInId: after!.id, state: after!.state, version: after!.version };
});
