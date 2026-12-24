/**
 * Interviews: an Interview of a Candidacy at a stage of its Opening, with a start instant and its
 * IANA time zone, a duration, a mode (on site at a Work Location or a place, video with a link,
 * phone), its organiser, the interviewers of the hiring team and named outside attendees, who get
 * no access.
 *
 * - `scheduleInterview` adds an interviewer who is not on the team yet as an interviewer and warns
 *   of an interviewer the `recruiting.availability` port says is unavailable (or `unknown` while
 *   nobody answers it); each interviewer is notified.
 * - `rescheduleInterview` and `cancelInterview` are revisions of the same Interview: its calendar UID
 *   stays and its sequence grows, so the `.ics` updates the event a calendar already holds.
 * - `recordInterviewOutcome`: after the start, held or a no-show (and who did not show), by
 *   someone who runs the selection or an interviewer of the Interview.
 *
 * Each command writes its audit event. Nothing is published to the outbox (no event per step).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { addBusinessDays, calendarOfLegalEntity } from '../../../kernel/calendar';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { Duration } from '../../../kernel/quantities';
import { schedule } from '../../../kernel/scheduler';
import { Instant, TimeZone } from '../../../kernel/time';
import { type CandidacyRow, managedCandidacy, reachedCandidacy } from '../candidacies/access';
import { actorId, groupErrors, text } from '../configuration/errors';
import { findOpening, liveStages } from '../openings/openings';
import { ensureOnTeam } from './access';
import {
  INTERVIEW_MODES, type InterviewMode, type InterviewState, MAX_DURATION_MINUTES, MAX_INTERVIEWERS, MAX_OUTSIDE_ATTENDEES, MAX_TEXT, MIN_DURATION_MINUTES, NO_SHOW_PARTIES,
  type NoShowParty, outcomeCheck,
} from './domain/model';
import { interviewCancelledType, interviewChangedType, interviewKind, interviewReminder, interviewReminderType, interviewScheduledType } from './kinds';
import { availabilityOf } from './ports';
import { recruitingInterview, recruitingInterviewParticipant, recruitingInterviewRevision } from './schema';

const { refuse, notFound } = groupErrors('evaluation');

export type InterviewRow = typeof recruitingInterview.$inferSelect;

export interface WhenAndWhere {
  readonly startsAt: string;
  readonly timeZone: string;
  readonly durationMinutes: number;
  readonly mode: InterviewMode;
  readonly workLocationId?: Id | null;
  readonly place?: string | null;
  readonly link?: string | null;
}

export interface ScheduleInterviewInput extends WhenAndWhere {
  readonly candidacyId: Id;
  /** A live stage of the Opening; default the Candidacy's current stage. */
  readonly stageId?: Id | null;
  readonly interviewerPersonIds: readonly Id[];
  /** Named outside attendees: text only, no access. */
  readonly outsideAttendees?: readonly string[];
}

export interface InterviewResult {
  readonly id: Id;
  readonly state: InterviewState;
  readonly sequence: number;
  readonly version: number;
  /** Interviewers the availability port says are away during the Interview. */
  readonly unavailable: readonly Id[];
  /** Whether nobody could say for at least one interviewer (no port, or no answer). */
  readonly availabilityUnknown: boolean;
}

const subjectOf = (row: Pick<InterviewRow, 'id' | 'personId' | 'legalEntityId'>) => ({ kind: interviewKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId });

/** The checked time, place and mode of an Interview. */
function checkedWhen(input: WhenAndWhere): { startsAt: Instant; timeZone: TimeZone; durationMinutes: number; mode: InterviewMode; workLocationId: Id | null; place: string | null; link: string | null } {
  let startsAt: Instant;
  let timeZone: TimeZone;
  try {
    startsAt = Instant.parse(input.startsAt);
  }
  catch {
    throw refuse('invalid_input', 'starts_at_invalid', ['startsAt']);
  }
  try {
    timeZone = TimeZone.parse(input.timeZone);
  }
  catch {
    throw refuse('invalid_input', 'time_zone_invalid', ['timeZone']);
  }
  const minutes = input.durationMinutes;
  if (!Number.isInteger(minutes) || minutes < MIN_DURATION_MINUTES || minutes > MAX_DURATION_MINUTES) throw refuse('invalid_input', 'duration_invalid', ['durationMinutes']);
  if (!(INTERVIEW_MODES as readonly string[]).includes(input.mode)) throw refuse('invalid_input', 'mode_invalid', ['mode']);
  const place = text(input.place);
  const link = text(input.link);
  if (place !== null && place.length > 300) throw refuse('invalid_input', 'text_too_long', ['place']);
  if (input.mode === 'video') {
    if (link === null || !/^https:\/\/\S+$/.test(link) || link.length > 500) throw refuse('invalid_input', 'link_required', ['link']);
  }
  if (input.mode === 'on_site' && place === null && !input.workLocationId) throw refuse('invalid_input', 'place_required', ['place']);
  return { startsAt, timeZone, durationMinutes: minutes, mode: input.mode, workLocationId: input.workLocationId ?? null, place, link: input.mode === 'video' ? link : null };
}

function reasonOf(value: string | null | undefined, required: boolean): string | null {
  const reason = text(value);
  if (required && reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (reason !== null && reason.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['reason']);
  return reason;
}

export async function interviewRows(ctx: OperationContext, where: { candidacyIds?: readonly Id[]; ids?: readonly Id[] }): Promise<InterviewRow[]> {
  if ((where.candidacyIds && where.candidacyIds.length === 0) || (where.ids && where.ids.length === 0)) return [];
  return ctx.tx.select().from(recruitingInterview).where(and(
    eq(recruitingInterview.organizationId, ctx.organization.id),
    where.candidacyIds ? inArray(recruitingInterview.candidacyId, [...where.candidacyIds]) : undefined,
    where.ids ? inArray(recruitingInterview.id, [...where.ids]) : undefined,
  ));
}

export type ParticipantRow = typeof recruitingInterviewParticipant.$inferSelect;

export async function participantsOf(ctx: OperationContext, interviewIds: readonly Id[]): Promise<ParticipantRow[]> {
  if (interviewIds.length === 0) return [];
  return ctx.tx.select().from(recruitingInterviewParticipant)
    .where(and(eq(recruitingInterviewParticipant.organizationId, ctx.organization.id), inArray(recruitingInterviewParticipant.interviewId, [...interviewIds])));
}

const interviewersOf = (participants: readonly ParticipantRow[]) => participants.flatMap(item => (item.role === 'interviewer' && item.personId ? [item.personId] : []));

/** The notification sent to each interviewer: the Opening's title (never on a confidential Opening) and the start, no name. */
async function tellInterviewers(ctx: CommandContext, row: InterviewRow, kind: 'scheduled' | 'changed' | 'cancelled' | 'reminder'): Promise<void> {
  const interviewers = interviewersOf(await participantsOf(ctx, [row.id]));
  if (interviewers.length === 0) return;
  const opening = await findOpening(ctx, row.openingId);
  const type = { scheduled: interviewScheduledType, changed: interviewChangedType, cancelled: interviewCancelledType, reminder: interviewReminderType }[kind];
  await emit(ctx, {
    type,
    recipients: interviewers.map(personId => ({ personId })),
    subject: { kind: interviewKind, id: row.id },
    params: { opening: opening.confidential ? '—' : opening.title, startsAt: row.startsAt },
    key: `${type.key}:${row.id}:${row.sequence}`,
  });
}

async function scheduleReminder(ctx: CommandContext, row: InterviewRow): Promise<void> {
  if (!Instant.isBefore(ctx.clock.now(), row.startsAt)) return;
  const calendar = await calendarOfLegalEntity(ctx, { legalEntityId: row.legalEntityId });
  const prior = await addBusinessDays(ctx, { calendar, from: Instant.inZone(row.startsAt, row.timeZone).date, days: -1, dayKind: 'labour' });
  if (prior.status !== 'found' || prior.date <= Instant.inZone(ctx.clock.now(), row.timeZone).date) return;
  await schedule(ctx, interviewReminder, {
    subject: subjectOf(row), key: `interview-reminder:${row.id}:${row.sequence}`,
    due: { date: prior.date, timeZone: row.timeZone }, payload: { id: row.id, sequence: row.sequence },
  });
}

export async function remindInterviewers(ctx: CommandContext, input: { id: Id; sequence: number }): Promise<void> {
  const [row] = await interviewRows(ctx, { ids: [input.id] });
  if (!row || row.sequence !== input.sequence || row.state !== 'scheduled' || !Instant.isBefore(ctx.clock.now(), row.startsAt)) return;
  await tellInterviewers(ctx, row, 'reminder');
}

async function writeRevision(ctx: CommandContext, row: InterviewRow, reason: string | null): Promise<Id> {
  const [revision] = await ctx.tx.insert(recruitingInterviewRevision).values({
    organizationId: ctx.organization.id,
    interviewId: row.id,
    sequence: row.sequence,
    state: row.state,
    startsAt: row.startsAt,
    timeZone: row.timeZone,
    durationMinutes: row.durationMinutes,
    mode: row.mode,
    place: row.place,
    link: row.link,
    reason,
    at: ctx.clock.now(),
    actor: actorId(ctx),
  }).returning({ id: recruitingInterviewRevision.id });
  return revision!.id;
}

async function availabilityFor(ctx: OperationContext, row: InterviewRow, interviewers: readonly Id[]) {
  const to = Instant.plus(row.startsAt, Duration.minutes(row.durationMinutes));
  const answered = await availabilityOf(ctx, { personIds: interviewers, from: row.startsAt, to });
  return {
    unavailable: interviewers.filter(personId => answered.get(personId) === 'unavailable'),
    availabilityUnknown: interviewers.some(personId => answered.get(personId) === 'unknown'),
  };
}

const resultOf = (row: InterviewRow, availability: { unavailable: readonly Id[]; availabilityUnknown: boolean }): InterviewResult => ({
  id: row.id,
  state: row.state,
  sequence: row.sequence,
  version: row.version,
  ...availability,
});

/** Schedules an Interview and writes its first revision; the command and the demo come here. */
export async function writeInterview(ctx: CommandContext, candidacy: CandidacyRow, input: ScheduleInterviewInput & { readonly newId?: Id }): Promise<InterviewResult> {
  if (candidacy.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
  const stages = await liveStages(ctx, [candidacy.openingId]);
  const stageId = input.stageId ?? candidacy.stageId;
  const stage = stages.find(item => item.id === stageId);
  if (!stage) throw refuse('invalid_input', 'stage_not_of_opening', ['stageId']);
  if (stage.kind === 'offer') throw refuse('invalid_input', 'stage_not_for_interviews', ['stageId']);
  const when = checkedWhen(input);
  const interviewers = [...new Set(input.interviewerPersonIds)];
  if (interviewers.length === 0 || interviewers.length > MAX_INTERVIEWERS) throw refuse('invalid_input', 'interviewers_required', ['interviewerPersonIds']);
  const outside = [...new Set((input.outsideAttendees ?? []).map(name => name.trim()).filter(name => name !== ''))];
  if (outside.length > MAX_OUTSIDE_ATTENDEES || outside.some(name => name.length > 120)) throw refuse('invalid_input', 'outside_attendees_invalid', ['outsideAttendees']);
  await ensureOnTeam(ctx, candidacy, interviewers, 'interviewerPersonIds');
  const id = input.newId ?? newId();
  const [row] = await ctx.tx.insert(recruitingInterview).values({
    id,
    organizationId: ctx.organization.id,
    candidacyId: candidacy.id,
    openingId: candidacy.openingId,
    stageId: stage.id,
    personId: candidacy.personId,
    legalEntityId: candidacy.legalEntityId,
    unitId: candidacy.unitId,
    ...when,
    organiserPersonId: await linkedPersonOf(ctx),
    calendarUid: `${id}@huvela`,
    createdBy: actorId(ctx),
  }).returning();
  const participants = await ctx.tx.insert(recruitingInterviewParticipant).values([
    ...interviewers.map(personId => ({ organizationId: ctx.organization.id, interviewId: id, role: 'interviewer' as const, personId })),
    ...outside.map(outsideName => ({ organizationId: ctx.organization.id, interviewId: id, role: 'outside' as const, outsideName })),
  ]).returning({ id: recruitingInterviewParticipant.id });
  const revision = await writeRevision(ctx, row!, null);
  await recordAuditEvent(ctx, {
    action: 'recruiting.interview.scheduled',
    subject: subjectOf(row!),
    changes: [
      { table: recruitingInterview, id, fields: [{ column: recruitingInterview.candidacyId, to: candidacy.id }, { column: recruitingInterview.startsAt, to: row!.startsAt }, { column: recruitingInterview.mode, to: row!.mode }] },
      { table: recruitingInterviewRevision, id: revision, fields: [recruitingInterviewRevision.sequence] },
      ...participants.map(({ id }) => ({ table: recruitingInterviewParticipant, id, fields: [recruitingInterviewParticipant.role] })),
    ],
  });
  await tellInterviewers(ctx, row!, 'scheduled');
  await scheduleReminder(ctx, row!);
  return resultOf(row!, await availabilityFor(ctx, row!, interviewers));
}

/** Schedules an Interview of a Candidacy whose selection the actor runs. */
export const scheduleInterview = defineCommand('recruiting.scheduleInterview', async (ctx, input: ScheduleInterviewInput): Promise<InterviewResult> =>
  writeInterview(ctx, await managedCandidacy(ctx, input.candidacyId, { expectVersion: false }), input));

/** An Interview locked for a change by someone who runs its Candidacy's selection, at the version last read. */
async function managedInterview(ctx: CommandContext, id: Id): Promise<{ row: InterviewRow; candidacy: CandidacyRow }> {
  const [found] = await ctx.tx.select({ candidacyId: recruitingInterview.candidacyId }).from(recruitingInterview)
    .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, id)));
  if (!found) throw notFound('interview');
  const candidacy = await managedCandidacy(ctx, found.candidacyId, { expectVersion: false });
  const [row] = await ctx.tx.select().from(recruitingInterview)
    .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, id))).for('update');
  ctx.expectVersion(row!.version);
  return { row: row!, candidacy };
}

async function updateInterview(ctx: CommandContext, row: InterviewRow, values: Partial<typeof recruitingInterview.$inferInsert>): Promise<InterviewRow> {
  const [updated] = await ctx.tx.update(recruitingInterview).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, row.id))).returning();
  return updated!;
}

/** Moves a scheduled Interview to another time or place, as a revision of the same Interview (send the version last read). */
export const rescheduleInterview = defineCommand('recruiting.rescheduleInterview', async (ctx, input: WhenAndWhere & { id: Id; reason?: string | null }): Promise<InterviewResult> => {
  const { row } = await managedInterview(ctx, input.id);
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', 'interview_not_scheduled');
  const when = checkedWhen(input);
  const reason = reasonOf(input.reason, false);
  const updated = await updateInterview(ctx, row, { ...when, sequence: row.sequence + 1 });
  const revision = await writeRevision(ctx, updated, reason);
  await recordAuditEvent(ctx, {
    action: 'recruiting.interview.rescheduled',
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: recruitingInterview, id: row.id, fields: [{ column: recruitingInterview.startsAt, from: row.startsAt, to: updated.startsAt }, { column: recruitingInterview.sequence, to: updated.sequence }] },
      { table: recruitingInterviewRevision, id: revision, fields: [recruitingInterviewRevision.sequence] },
    ],
  });
  await tellInterviewers(ctx, updated, 'changed');
  await scheduleReminder(ctx, updated);
  return resultOf(updated, await availabilityFor(ctx, updated, interviewersOf(await participantsOf(ctx, [row.id]))));
});

/** Cancels a scheduled Interview with a reason (send the version last read). */
export const cancelInterview = defineCommand('recruiting.cancelInterview', async (ctx, input: { id: Id; reason: string }): Promise<InterviewResult> => {
  const { row } = await managedInterview(ctx, input.id);
  if (row.state !== 'scheduled') throw refuse('domain_rule_violated', 'interview_not_scheduled');
  const reason = reasonOf(input.reason, true);
  const updated = await updateInterview(ctx, row, { state: 'cancelled', cancelReason: reason, sequence: row.sequence + 1 });
  const revision = await writeRevision(ctx, updated, reason);
  await recordAuditEvent(ctx, {
    action: 'recruiting.interview.cancelled',
    subject: subjectOf(row),
    reason: reason!,
    changes: [
      { table: recruitingInterview, id: row.id, fields: [{ column: recruitingInterview.state, from: 'scheduled', to: 'cancelled' }, recruitingInterview.cancelReason] },
      { table: recruitingInterviewRevision, id: revision, fields: [recruitingInterviewRevision.sequence] },
    ],
  });
  await tellInterviewers(ctx, updated, 'cancelled');
  return resultOf(updated, { unavailable: [], availabilityUnknown: false });
});

/**
 * Records that a scheduled Interview was held or that someone did not show, once its start has
 * passed: by someone who runs the selection, or by one of its interviewers (the check-in on a
 * phone). Send the version last read.
 */
export const recordInterviewOutcome = defineCommand('recruiting.recordInterviewOutcome', async (ctx, input: { id: Id; outcome: 'held' | 'no_show'; noShowParty?: NoShowParty | null }): Promise<InterviewResult> => {
  const [found] = await ctx.tx.select().from(recruitingInterview)
    .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, input.id)));
  if (!found) throw notFound('interview');
  const me = await linkedPersonOf(ctx);
  const interviewer = me !== null && interviewersOf(await participantsOf(ctx, [found.id])).includes(me);
  let row: InterviewRow;
  if (interviewer) {
    // The interviewer still reaches the Candidacy through the hiring team.
    await reachedCandidacy(ctx, found.candidacyId);
    [row] = await ctx.tx.select().from(recruitingInterview)
      .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, input.id))).for('update') as [InterviewRow];
    ctx.expectVersion(row.version);
  }
  else {
    ({ row } = await managedInterview(ctx, input.id));
  }
  if (input.outcome !== 'held' && input.outcome !== 'no_show') throw refuse('invalid_input', 'outcome_invalid', ['outcome']);
  const party = input.outcome === 'no_show' ? input.noShowParty ?? null : null;
  if (input.outcome === 'no_show' && (party === null || !(NO_SHOW_PARTIES as readonly string[]).includes(party))) throw refuse('invalid_input', 'no_show_party_required', ['noShowParty']);
  const check = outcomeCheck({ state: row.state, started: !Instant.isBefore(ctx.clock.now(), row.startsAt) });
  if (!check.ok) throw refuse('domain_rule_violated', check.rule);
  const updated = await updateInterview(ctx, row, { state: input.outcome, noShowParty: party, outcomeAt: ctx.clock.now(), outcomeBy: actorId(ctx) });
  await recordAuditEvent(ctx, {
    action: input.outcome === 'held' ? 'recruiting.interview.held' : 'recruiting.interview.no_show',
    subject: subjectOf(row),
    changes: [{ table: recruitingInterview, id: row.id, fields: [{ column: recruitingInterview.state, from: 'scheduled', to: input.outcome }, { column: recruitingInterview.noShowParty, to: party }] }],
  });
  return resultOf(updated, { unavailable: [], availabilityUnknown: false });
});
