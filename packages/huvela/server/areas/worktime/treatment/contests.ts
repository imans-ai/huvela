/**
 * Contests: the worker's objection to a treatment, a day or a statement, with text. It goes to a
 * holder of `huvela.time.treat` other than the author of what is contested, and ends `upheld`,
 * `partly_upheld` or `dismissed` with a written answer; correcting the time is still a Treatment
 * Request. An open Contest is the `open_contest` finding of its day, which blocks the closing of
 * that Time Sheet.
 *
 * - `contest(ctx, { relationshipId, target: 'treatment' | 'day', targetId?, day?, text })`: the
 *   worker only (the self rule of `huvela.time.request`). A statement is contested through the
 *   closing group, which calls `openContest` here.
 * - `answerContest(ctx, { contestId, outcome, answer })`: a time specialist, never the author of
 *   what is contested, nor the worker.
 * - `withdrawContest(ctx, { contestId })`: the worker.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { auditSubjectOf } from './apply';
import { contestResolved } from './events';
import { contestKind } from './kinds';
import { contestAnsweredType } from './notices';
import { type ContestState, type ContestTarget, worktimeContest, worktimeTreatmentRequest } from './schema';
import { type RelationshipSubject, actorId, authorizeSpecialist, authorizeWorker, cleanText, refusal, relationshipSubject, touchDay } from './shared';
import { type ContestView, contestView } from './views';

export interface OpenContestInput {
  readonly subject: RelationshipSubject;
  readonly target: ContestTarget;
  readonly targetId: Id | null;
  readonly day: LocalDate | null;
  readonly text: string;
  /** The Host User who authored what is contested (the treatment's author, the sheet's closer). */
  readonly contestedAuthor: string | null;
}

type ContestRow = typeof worktimeContest.$inferSelect;

async function touchContestDay(ctx: CommandContext, row: ContestRow): Promise<void> {
  if (row.operationalDay) await touchDay(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, day: row.operationalDay, cause: 'treatment' });
}

/** Opens a Contest for the worker, who must be its subject (checked here). For the area's other groups. */
export async function openContest(ctx: CommandContext, input: OpenContestInput): Promise<ContestView> {
  await authorizeWorker(ctx, input.subject);
  const text = cleanText(input.text, 'text', 4000);
  if (text === null) throw refusal('invalid_input', 'contest_text_required', 'text');
  const [row] = await ctx.tx.insert(worktimeContest).values({
    id: newId(),
    organizationId: ctx.organization.id,
    personId: input.subject.personId,
    relationshipId: input.subject.relationshipId,
    legalEntityId: input.subject.legalEntityId,
    target: input.target,
    targetId: input.targetId,
    operationalDay: input.day,
    text,
    state: 'open',
    contestedAuthor: input.contestedAuthor,
    openedAt: ctx.clock.now(),
  }).returning();
  if (!row) throw new TypeError('The Contest was not inserted');
  await recordAuditEvent(ctx, {
    action: 'worktime.contest.opened',
    subject: auditSubjectOf(contestKind, row),
    changes: [{ table: worktimeContest, id: row.id, fields: [{ column: worktimeContest.target, to: input.target }, worktimeContest.text] }],
  });
  await touchContestDay(ctx, row);
  return contestView(row);
}

export const contest = defineCommand('worktime.contest', async (ctx, input: { relationshipId: Id; target: 'treatment' | 'day'; targetId?: Id | null; day?: LocalDate | null; text: string }): Promise<ContestView> => {
  const subject = await relationshipSubject(ctx, input.relationshipId);
  if (input.target === 'treatment') {
    if (!input.targetId) throw refusal('invalid_input', 'target_required', 'targetId');
    const [request] = await ctx.tx.select().from(worktimeTreatmentRequest)
      .where(and(eq(worktimeTreatmentRequest.organizationId, ctx.organization.id), eq(worktimeTreatmentRequest.id, input.targetId)));
    if (!request || request.relationshipId !== subject.relationshipId) throw refusal('not_found', 'request_not_found', 'targetId');
    if (request.state !== 'applied') throw refusal('domain_rule_violated', 'only_applied_contested', 'targetId');
    return openContest(ctx, {
      subject,
      target: 'treatment',
      targetId: request.id,
      day: request.operationalDay,
      text: input.text,
      contestedAuthor: request.requestedBy,
    });
  }
  if (!input.day) throw refusal('invalid_input', 'day_required', 'day');
  return openContest(ctx, { subject, target: 'day', targetId: null, day: LocalDate.parse(input.day), text: input.text, contestedAuthor: null });
});

async function lockContest(ctx: CommandContext, id: Id): Promise<ContestRow> {
  const [row] = await ctx.tx.select().from(worktimeContest)
    .where(and(eq(worktimeContest.organizationId, ctx.organization.id), eq(worktimeContest.id, id)))
    .for('update');
  if (!row) throw refusal('not_found', 'contest_not_found', 'contestId');
  return row;
}

export const answerContest = defineCommand('worktime.answerContest', async (ctx, input: { contestId: Id; outcome: Extract<ContestState, 'upheld' | 'partly_upheld' | 'dismissed'>; answer: string }): Promise<ContestView> => {
  const row = await lockContest(ctx, input.contestId);
  ctx.expectVersion(row.version);
  const subject = await relationshipSubject(ctx, row.relationshipId);
  await authorizeSpecialist(ctx, subject);
  if (row.state !== 'open') throw refusal('domain_rule_violated', 'contest_not_open');
  const by = actorId(ctx);
  if (row.contestedAuthor !== null && row.contestedAuthor === by) throw refusal('no_access', 'author_cannot_answer');
  const me = await linkedPersonOf(ctx);
  if (me !== null && me === row.personId) throw refusal('no_access', 'author_cannot_answer');
  const answer = cleanText(input.answer, 'answer', 4000);
  if (answer === null) throw refusal('invalid_input', 'answer_required', 'answer');
  const [updated] = await ctx.tx.update(worktimeContest)
    .set({ state: input.outcome, answer, answeredBy: by, answeredAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(worktimeContest.organizationId, ctx.organization.id), eq(worktimeContest.id, row.id)))
    .returning();
  if (!updated) throw refusal('not_found', 'contest_not_found', 'contestId');
  await recordAuditEvent(ctx, {
    action: 'worktime.contest.answered',
    subject: auditSubjectOf(contestKind, row),
    changes: [{ table: worktimeContest, id: row.id, fields: [{ column: worktimeContest.state, from: row.state, to: input.outcome }, worktimeContest.answer] }],
  });
  await touchContestDay(ctx, row);
  await publish(ctx, contestResolved, {
    subject: { kind: contestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { contestId: row.id, relationshipId: row.relationshipId, outcome: input.outcome },
  });
  await emit(ctx, {
    type: contestAnsweredType,
    recipients: [{ personId: row.personId }],
    subject: { kind: contestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    key: `worktime.contest_answered:${row.id}`,
  });
  return contestView(updated);
});

export const withdrawContest = defineCommand('worktime.withdrawContest', async (ctx, input: { contestId: Id }): Promise<ContestView> => {
  const row = await lockContest(ctx, input.contestId);
  ctx.expectVersion(row.version);
  await authorizeWorker(ctx, await relationshipSubject(ctx, row.relationshipId));
  if (row.state !== 'open') throw refusal('domain_rule_violated', 'contest_not_open');
  const [updated] = await ctx.tx.update(worktimeContest)
    .set({ state: 'withdrawn', version: row.version + 1 })
    .where(and(eq(worktimeContest.organizationId, ctx.organization.id), eq(worktimeContest.id, row.id)))
    .returning();
  if (!updated) throw refusal('not_found', 'contest_not_found', 'contestId');
  await recordAuditEvent(ctx, {
    action: 'worktime.contest.withdrawn',
    subject: auditSubjectOf(contestKind, row),
    changes: [{ table: worktimeContest, id: row.id, fields: [{ column: worktimeContest.state, from: row.state, to: 'withdrawn' }] }],
  });
  await touchContestDay(ctx, row);
  return contestView(updated);
});
