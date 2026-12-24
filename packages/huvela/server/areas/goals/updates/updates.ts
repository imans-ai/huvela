/**
 * Goal Updates: `postUpdate` and `correctUpdate`.
 *
 * - `postUpdate(ctx, { goalId, asOf, status?, note?, readings?, evidence? })`: an update of an
 *   active goal, dated `asOf` (not in the future, inside the cycle). The owner of a person goal, the
 *   Accountable or the Unit Head of a collective one post everything; the current manager or a
 *   Goals Steward record it for them (Readings, note and evidence, and the status only where the
 *   cycle allows it), labelled as recorded for the owner, who is told; a Reporter posts Readings of
 *   their own Key Results alone. Send an idempotency key.
 * - `correctUpdate(ctx, { updateId, reason, asOf?, status?, note?, readings?, evidence? })`: by the
 *   author, a new update that supersedes theirs, with a reason; what it leaves out is carried over.
 *   The corrected one stays in the history and no longer counts. An update is corrected once.
 *
 * There is no approval of updates. Hidden: who may write what and on whose behalf, the checks of
 * each Reading against its line, the cycle's dates in its time zone, the reminder of the next slot.
 */
import { and, eq } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { resultWatch } from '../closing/streams';
import { type CycleRow, cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_USE, goalKind, noPermission, notFound, refuse, refuseFields } from '../cycles/kinds';
import { authorityOver } from '../plans/authority';
import { type GoalRow, findGoal, ownerFactsOfGoal, subjectOf } from '../plans/goals';
import { goalsKeyResult } from '../plans/schema';
import { visibleGoals } from '../plans/visibility';
import { type CheckedUpdate, type EvidenceInput, type NoteInput, REASON_MAX, type ReadingInput, type UpdateContent, type UpdateRights, checkUpdate } from './domain/update';
import { recordedForYouType, updateNotFound } from './kinds';
import { type GoalUpdatesView, goalUpdatesOf } from './reads';
import { scheduleReminder } from './reminders';
import { goalsReading, goalsUpdate, goalsUpdateEvidence } from './schema';

export type UpdateRow = typeof goalsUpdate.$inferSelect;

export interface PostUpdateInput extends UpdateContent {
  readonly goalId: Id;
  readonly asOf: LocalDate;
}

export interface CorrectUpdateInput {
  readonly updateId: Id;
  readonly reason: string;
  readonly asOf?: LocalDate | null;
  readonly status?: UpdateContent['status'];
  readonly note?: NoteInput | null;
  readonly readings?: readonly ReadingInput[] | null;
  readonly evidence?: readonly EvidenceInput[] | null;
}

/** Who writes, and why they may: decided here, or by the demo for its fictional actors. */
export interface Writer {
  readonly rights: UpdateRights;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
}

/** The date a cycle's rules are read on: today, kept inside the cycle. */
const dateIn = (ctx: OperationContext, cycle: CycleRow): LocalDate => LocalDate.min(LocalDate.max(cycleToday(ctx, cycle), cycle.startsOn), cycle.endsOn);

/** Why the actor may write an update of a goal, or the typed refusal (a goal they do not see is not found). */
export async function writerOf(ctx: OperationContext, goal: GoalRow, cycle: CycleRow): Promise<Writer> {
  if (goal.visibility === 'confidential' && !(await visibleGoals(ctx, { kind: 'goal', goalId: goal.id })).length) throw notFound('goal');
  const viewer = await accessContext(ctx);
  const authority = await authorityOver(ctx, ownerFactsOfGoal(goal), dateIn(ctx, cycle));
  const ownRelationship = goal.ownerPersonId !== null && goal.ownerPersonId === viewer.personId ? goal.ownerRelationshipId : null;
  const relationshipId = ownRelationship ?? viewer.relationshipIds[0] ?? null;
  if (authority === 'owner' || authority === 'accountable' || authority === 'unit_head') return { rights: { as: 'owner' }, personId: viewer.personId, relationshipId };
  if (authority === 'manager' || authority === 'steward') {
    const settings = cycle.settings;
    return { rights: { as: 'on_behalf', mayDeclareStatus: settings.managerDeclaresStatus === true }, personId: viewer.personId, relationshipId };
  }
  if (ctx.can(GOALS_USE) && viewer.personId !== null) {
    const [line] = await ctx.tx.select({ id: goalsKeyResult.id }).from(goalsKeyResult)
      .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, goal.id), eq(goalsKeyResult.reporterPersonId, viewer.personId)))
      .limit(1);
    if (line) return { rights: { as: 'reporter' }, personId: viewer.personId, relationshipId };
  }
  if ((await visibleGoals(ctx, { kind: 'goal', goalId: goal.id })).length === 0) throw notFound('goal');
  throw refuse('no_access', 'not_your_goal');
}

/** The checks of an update against its goal and the writer; the checked content, or the typed refusal. */
async function checked(ctx: OperationContext, goal: GoalRow, cycle: CycleRow, writer: Writer, input: UpdateContent & { readonly asOf: LocalDate }): Promise<CheckedUpdate> {
  if (goal.state !== 'active') throw refuse('domain_rule_violated', 'goal_not_active');
  const asOf = LocalDate.parse(input.asOf);
  if (LocalDate.isAfter(asOf, cycleToday(ctx, cycle))) throw refuse('invalid_input', 'as_of_in_future', ['asOf']);
  if (LocalDate.isBefore(asOf, cycle.startsOn) || LocalDate.isAfter(asOf, cycle.endsOn)) throw refuse('invalid_input', 'as_of_outside_cycle', ['asOf']);
  const lines = await ctx.tx.select().from(goalsKeyResult)
    .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, goal.id)));
  const result = checkUpdate(input, lines.map(line => ({
    id: line.id,
    kind: line.kind,
    source: line.source,
    state: line.state,
    milestones: line.milestones,
    reportedByAuthor: writer.personId !== null && line.reporterPersonId === writer.personId,
  })), writer.rights);
  if (!result.update) throw refuseFields(result.problems);
  return result.update;
}

/** Writes an update with every rule but who the writer is, which the command decides (or the demo); returns its row. */
export async function writeUpdate(ctx: CommandContext, input: PostUpdateInput, options: { readonly writer?: Writer; readonly supersedes?: UpdateRow; readonly reason?: string; readonly newId?: Id } = {}): Promise<UpdateRow> {
  const goal = await findGoal(ctx, input.goalId, { lock: true });
  if (!goal) throw notFound('goal');
  const cycle = await requireCycle(ctx, goal.cycleId);
  const writer = options.writer ?? await writerOf(ctx, goal, cycle);
  const content = await checked(ctx, goal, cycle, writer, input);
  const subject = goal.ownerPersonId ?? goal.accountablePersonId;
  const onBehalf = writer.rights.as === 'on_behalf' && subject !== null && subject !== writer.personId ? subject : null;
  const [row] = await ctx.tx.insert(goalsUpdate).values({
    ...(options.newId ? { id: options.newId } : {}),
    organizationId: ctx.organization.id,
    goalId: goal.id,
    asOf: LocalDate.parse(input.asOf),
    recordedAt: ctx.clock.now(),
    authorPersonId: writer.personId,
    authorRelationshipId: writer.relationshipId,
    onBehalfOfPersonId: onBehalf,
    status: content.status,
    noteProgress: content.note.progress,
    noteObstacles: content.note.obstacles,
    noteNext: content.note.nextSteps,
    supersedesUpdateId: options.supersedes?.id ?? null,
    reason: options.reason ?? null,
  }).returning() as [UpdateRow];
  const readings = content.readings.length === 0
    ? []
    : await ctx.tx.insert(goalsReading).values(content.readings.map(reading => ({
        organizationId: ctx.organization.id,
        goalId: goal.id,
        updateId: row.id,
        keyResultId: reading.keyResultId as Id,
        asOf: row.asOf,
        value: reading.value,
        milestonesDone: reading.milestonesDone,
        done: reading.done,
      }))).returning({ id: goalsReading.id });
  if (content.evidence.length > 0) {
    await ctx.tx.insert(goalsUpdateEvidence).values(content.evidence.map(link => ({ organizationId: ctx.organization.id, updateId: row.id, url: link.url, label: link.label })));
  }
  if (cycle.state === 'closed' && (readings.length > 0 || options.supersedes)) {
    const replaced = options.supersedes?.asOf ?? row.asOf;
    await reportWrite(ctx, {
      ...resultWatch(goal), from: LocalDate.min(row.asOf, replaced), to: LocalDate.addDays(LocalDate.max(row.asOf, replaced), 1),
      cause: { kind: 'goal_update', id: row.id },
    });
  }
  await recordAuditEvent(ctx, {
    action: options.supersedes ? 'goals.update.corrected' : 'goals.update.posted',
    subject: subjectOf(goal),
    ...(options.reason ? { reason: options.reason } : {}),
    changes: [
      { table: goalsUpdate, id: row.id, fields: [goalsUpdate.asOf, goalsUpdate.status, goalsUpdate.onBehalfOfPersonId, goalsUpdate.supersedesUpdateId] },
      ...readings.map(reading => ({ table: goalsReading, id: reading.id, fields: [goalsReading.keyResultId, goalsReading.value, goalsReading.done] })),
    ],
  });
  if (onBehalf && goal.visibility !== 'confidential') {
    await emit(ctx, {
      type: recordedForYouType,
      recipients: [{ personId: onBehalf }],
      subject: { kind: goalKind, id: goal.id, personId: goal.ownerPersonId, relationshipId: goal.ownerRelationshipId, legalEntityId: goal.ownerLegalEntityId },
      params: { dateOn: row.asOf },
      key: `update-recorded:${row.id}`,
    });
  }
  if (subject) await scheduleReminder(ctx, subject);
  if (writer.rights.as === 'reporter' && writer.personId) await scheduleReminder(ctx, writer.personId);
  return row;
}

/** Corrects one's own update with a reason: a new update that supersedes it, carrying over what is left out. */
export async function writeCorrection(ctx: CommandContext, input: CorrectUpdateInput, options: { readonly writer?: Writer; readonly newId?: Id } = {}): Promise<UpdateRow> {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_required', ['reason']);
  const [original] = await ctx.tx.select().from(goalsUpdate)
    .where(and(eq(goalsUpdate.organizationId, ctx.organization.id), eq(goalsUpdate.id, input.updateId)))
    .for('update');
  if (!original) throw updateNotFound();
  const goal = await findGoal(ctx, original.goalId);
  if (!goal) throw updateNotFound();
  const cycle = await requireCycle(ctx, goal.cycleId);
  const writer = options.writer ?? await writerOf(ctx, goal, cycle).catch((error: unknown) => {
    // An update of a goal the actor does not see is not revealed either.
    throw error instanceof HuvelaError && error.code === 'not_found' ? updateNotFound() : error;
  });
  if (writer.personId === null || writer.personId !== original.authorPersonId) throw refuse('no_access', 'not_your_update');
  const [later] = await ctx.tx.select({ id: goalsUpdate.id }).from(goalsUpdate)
    .where(and(eq(goalsUpdate.organizationId, ctx.organization.id), eq(goalsUpdate.supersedesUpdateId, original.id)))
    .limit(1);
  if (later) throw refuse('domain_rule_violated', 'update_superseded');
  const before = await ctx.tx.select().from(goalsReading)
    .where(and(eq(goalsReading.organizationId, ctx.organization.id), eq(goalsReading.updateId, original.id)));
  const links = await ctx.tx.select().from(goalsUpdateEvidence)
    .where(and(eq(goalsUpdateEvidence.organizationId, ctx.organization.id), eq(goalsUpdateEvidence.updateId, original.id)));
  return writeUpdate(ctx, {
    goalId: goal.id,
    asOf: input.asOf ?? original.asOf,
    status: input.status !== undefined ? input.status : original.status,
    note: input.note ?? { progress: original.noteProgress, obstacles: original.noteObstacles, nextSteps: original.noteNext },
    readings: input.readings ?? before.map(reading => ({ keyResultId: reading.keyResultId, value: reading.value, milestonesDone: reading.milestonesDone, done: reading.done })),
    evidence: input.evidence ?? links.map(link => ({ url: link.url, label: link.label })),
  }, { writer, supersedes: original, reason, ...(options.newId ? { newId: options.newId } : {}) });
}

function requireUser(ctx: OperationContext): void {
  if (!ctx.can(GOALS_USE)) throw noPermission(GOALS_USE);
}

/** Posts a Goal Update (send an idempotency key); returns the goal's updates as the viewer sees them. */
export const postUpdate = defineCommand('goals.postUpdate', async (ctx, input: PostUpdateInput): Promise<GoalUpdatesView> => {
  requireUser(ctx);
  const row = await writeUpdate(ctx, input);
  return goalUpdatesOf(ctx, row.goalId);
});

/** Corrects one's own Goal Update with a reason; returns the goal's updates as the viewer sees them. */
export const correctUpdate = defineCommand('goals.correctUpdate', async (ctx, input: CorrectUpdateInput): Promise<GoalUpdatesView> => {
  requireUser(ctx);
  const row = await writeCorrection(ctx, input);
  return goalUpdatesOf(ctx, row.goalId);
});
