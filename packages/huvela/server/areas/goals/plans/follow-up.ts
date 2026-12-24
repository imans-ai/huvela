import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_USE, notFound, refuse, requirePermission } from '../cycles/kinds';
import { authorityOver } from './authority';
import { goalsComment, goalsInitiative, initiativeStates } from './follow-up-schema';
import { type GoalRow, findGoal, ownerFactsOfGoal, subjectOf } from './goals';
import { type VisibleGoal, visibleGoals } from './visibility';

export const initiativeInput = z.object({ title: z.string().trim().min(1).max(250), responsibleRelationshipId: Id.schema.nullish(), dueOn: LocalDate.schema.nullish() });
type InitiativeInput = z.input<typeof initiativeInput>;
const initiativeEdit = initiativeInput.extend({ id: Id.schema.optional(), state: z.enum(initiativeStates).optional() });
export const saveInitiativeInput = initiativeEdit.extend({ goalId: Id.schema });
export const commentInput = z.object({ goalId: Id.schema, text: z.string().trim().min(1).max(2000) });
export const retractCommentInput = z.object({ goalId: Id.schema, commentId: Id.schema });

async function readableGoal(ctx: CommandContext, goalId: Id) {
  requirePermission(ctx, GOALS_USE);
  const row = await findGoal(ctx, goalId, { lock: true });
  const [visible] = row ? await visibleGoals(ctx, { kind: 'goal', goalId }) : [];
  if (!row || !visible) throw notFound('goal');
  return { row, visible };
}

export async function writeInitiative(ctx: CommandContext, row: GoalRow, input: InitiativeInput & { id?: Id; state?: typeof initiativeStates[number] }, ritualDecisionId?: Id) {
  const checked = initiativeEdit.safeParse(input);
  if (!checked.success) throw refuse('invalid_input', 'invalid_initiative');
  if (row.state === 'closed' || row.state === 'cancelled') throw refuse('domain_rule_violated', 'goal_not_editable');
  const on = cycleToday(ctx, await requireCycle(ctx, row.cycleId));
  const data = checked.data;
  if (data.responsibleRelationshipId && !(await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [data.responsibleRelationshipId] })).length) {
    throw refuse('invalid_input', 'relationship_not_in_force', ['responsibleRelationshipId']);
  }
  const where = data.id ? and(eq(goalsInitiative.organizationId, ctx.organization.id), eq(goalsInitiative.goalId, row.id), eq(goalsInitiative.id, data.id)) : undefined;
  const [prior] = where ? await ctx.tx.select().from(goalsInitiative).where(where).for('update') : [];
  if (where && !prior) throw refuse('not_found', 'initiative_not_found');
  if (prior) ctx.expectVersion(prior.version);
  const state = data.state ?? prior?.state ?? 'open';
  const values = { title: data.title, responsibleRelationshipId: data.responsibleRelationshipId ?? null, dueOn: data.dueOn ?? null,
    state, doneOn: state === 'done' ? prior?.doneOn ?? on : null, version: (prior?.version ?? 0) + 1 };
  const [saved] = where
    ? await ctx.tx.update(goalsInitiative).set(values).where(where).returning()
    : await ctx.tx.insert(goalsInitiative).values({ ...values, goalId: row.id, organizationId: ctx.organization.id, ritualDecisionId }).returning();
  await recordAuditEvent(ctx, { action: 'goals.initiative.saved', subject: subjectOf(row), changes: [{ table: goalsInitiative, id: saved!.id,
    fields: [goalsInitiative.title, goalsInitiative.responsibleRelationshipId, goalsInitiative.dueOn, goalsInitiative.state, goalsInitiative.ritualDecisionId] }] });
  return initiativeView(saved!);
}

export const saveInitiative = defineCommand('goals.saveInitiative', async (ctx, input: InitiativeInput & { goalId: Id; id?: Id; state?: typeof initiativeStates[number] }) => {
  const { row, visible } = await readableGoal(ctx, input.goalId);
  const on = cycleToday(ctx, await requireCycle(ctx, row.cycleId));
  if (visible.view !== 'full' || !await authorityOver(ctx, ownerFactsOfGoal(row), on)) throw refuse('no_access', 'not_your_goal');
  return writeInitiative(ctx, row, input);
});

const commentView = ({ id, authorRelationshipId, text, createdAt, retractedAt, version }: typeof goalsComment.$inferSelect) => ({ id, authorRelationshipId, text, createdAt, retractedAt, version });
const initiativeView = ({ id, title, responsibleRelationshipId, dueOn, doneOn, state, version, ritualDecisionId }: typeof goalsInitiative.$inferSelect) => ({
  id, title, responsibleRelationshipId, dueOn, doneOn, state, version, origin: ritualDecisionId ? 'ritual_decision' as const : 'manual' as const,
});

export const comment = defineCommand('goals.comment', async (ctx, input: { goalId: Id; text: string }) => {
  const { row, visible } = await readableGoal(ctx, input.goalId);
  const author = (await accessContext(ctx)).relationshipIds[0];
  if (!author || visible.view !== 'full') throw refuse('no_access', 'comment_audience');
  const text = z.string().trim().min(1).max(2000).safeParse(input.text);
  if (!text.success) throw refuse('invalid_input', 'invalid_comment');
  const [saved] = await ctx.tx.insert(goalsComment).values({ organizationId: ctx.organization.id, goalId: row.id, authorRelationshipId: author, text: text.data }).returning();
  await recordAuditEvent(ctx, { action: 'goals.comment.posted', subject: subjectOf(row), changes: [{ table: goalsComment, id: saved!.id, fields: [goalsComment.authorRelationshipId, goalsComment.text] }] });
  return commentView(saved!);
});

export const retractComment = defineCommand('goals.retractComment', async (ctx, input: { goalId: Id; commentId: Id }) => {
  const { row } = await readableGoal(ctx, input.goalId);
  const where = and(eq(goalsComment.organizationId, ctx.organization.id), eq(goalsComment.goalId, row.id), eq(goalsComment.id, input.commentId));
  const [prior] = await ctx.tx.select().from(goalsComment).where(where).for('update');
  if (!prior || !(await accessContext(ctx)).relationshipIds.includes(prior.authorRelationshipId)) throw refuse('not_found', 'comment_not_found');
  ctx.expectVersion(prior.version);
  if (prior.retractedAt) throw refuse('domain_rule_violated', 'comment_retracted');
  const [saved] = await ctx.tx.update(goalsComment).set({ text: null, retractedAt: ctx.clock.now(), version: prior.version + 1 }).where(where).returning();
  await recordAuditEvent(ctx, { action: 'goals.comment.retracted', subject: subjectOf(row), changes: [{ table: goalsComment, id: prior.id, fields: [goalsComment.text, goalsComment.retractedAt] }] });
  return commentView(saved!);
});

export async function followUpOf(ctx: OperationContext, goal: VisibleGoal) {
  if (goal.view !== 'full') return { initiatives: [], comments: [], mayComment: false };
  const initiatives = await ctx.tx.select().from(goalsInitiative).where(and(eq(goalsInitiative.organizationId, ctx.organization.id), eq(goalsInitiative.goalId, goal.row.id))).orderBy(goalsInitiative.createdAt, goalsInitiative.id);
  const comments = await ctx.tx.select().from(goalsComment).where(and(eq(goalsComment.organizationId, ctx.organization.id), eq(goalsComment.goalId, goal.row.id))).orderBy(goalsComment.createdAt, goalsComment.id);
  const viewer = await accessContext(ctx);
  return { initiatives: initiatives.map(initiativeView), mayComment: viewer.relationshipIds.length > 0,
    comments: comments.map(row => ({ ...commentView(row), mayRetract: !row.retractedAt && viewer.relationshipIds.includes(row.authorRelationshipId) })),
  };
}

export const initiativeDisposition = z.array(z.object({ id: Id.schema, state: z.enum(['done', 'dropped', 'copy']), successorId: Id.schema.optional() })).max(100);

export async function openInitiativesOf(ctx: OperationContext, goalId: Id) {
  return (await ctx.tx.select().from(goalsInitiative).where(and(eq(goalsInitiative.organizationId, ctx.organization.id), eq(goalsInitiative.goalId, goalId), eq(goalsInitiative.state, 'open'))).orderBy(goalsInitiative.createdAt, goalsInitiative.id)).map(initiativeView);
}

export async function settleInitiatives(ctx: CommandContext, goal: GoalRow, on: LocalDate, input?: z.output<typeof initiativeDisposition>) {
  const open = await ctx.tx.select().from(goalsInitiative).where(and(eq(goalsInitiative.organizationId, ctx.organization.id), eq(goalsInitiative.goalId, goal.id), eq(goalsInitiative.state, 'open'))).for('update');
  if (!open.length && !input?.length) return;
  const checked = initiativeDisposition.safeParse(input ?? []);
  if (!checked.success) throw refuse('invalid_input', 'invalid_initiative_disposition');
  const actions = new Map(checked.data.map(row => [row.id, row]));
  if (checked.data.length !== open.length || actions.size !== open.length || open.some(row => !actions.has(row.id))) {
    throw refuse('domain_rule_violated', 'open_initiatives_require_disposition', ['initiatives']);
  }
  for (const row of open) {
    const action = actions.get(row.id)!;
    if (action.state === 'copy') {
      const successor = action.successorId ? await findGoal(ctx, action.successorId, { lock: true }) : null;
      if (!successor || successor.predecessorGoalId !== goal.id || successor.state !== 'draft'
        || goal.visibility !== successor.visibility || !await authorityOver(ctx, ownerFactsOfGoal(successor), on)
        || !(await visibleGoals(ctx, { kind: 'goal', goalId: successor.id })).some(({ view }) => view === 'full')) {
        throw refuse('invalid_input', 'initiative_successor_unavailable', ['initiatives']);
      }
      await writeInitiative(ctx, successor, { title: row.title, dueOn: row.dueOn, responsibleRelationshipId: row.responsibleRelationshipId }, row.ritualDecisionId ?? undefined);
    }
    await ctx.tx.update(goalsInitiative).set({ state: action.state === 'done' ? 'done' : 'dropped', doneOn: action.state === 'done' ? on : null, version: row.version + 1 }).where(eq(goalsInitiative.id, row.id));
    await recordAuditEvent(ctx, { action: 'goals.initiative.settled', subject: subjectOf(goal), changes: [{ table: goalsInitiative, id: row.id, fields: [goalsInitiative.state, goalsInitiative.doneOn] }] });
  }
}
